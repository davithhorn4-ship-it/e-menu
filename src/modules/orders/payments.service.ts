import { createHmac, timingSafeEqual } from 'node:crypto';

import {
  ConflictException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CallbackResult,
  KitchenStatus,
  OrderEventType,
  PayMode,
  PaymentAttemptStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from '@prisma/client';

import { LiveEvents } from 'src/common/live/live-events';
import { AuditService } from 'src/modules/audit/audit.service';
import {
  accessUser,
  BranchAccessService,
  type BranchActor,
} from 'src/modules/branches/branch-access.service';
import { PrismaService } from 'src/prisma/prisma.service';
import { BakongClient } from './bakong.client';
import type { ProviderEventDto } from './dto/payment.dto';
import { generateKhqr, khqrAccountFrom, type KhqrAccount } from './khqr';
import {
  awaitingMoney,
  cancelPendingBillsFor,
  checkCashSplit,
  newReference,
  PAID_STATUSES,
  PAYMENT_TTL_MINUTES,
} from './payment-rules';
import { TableBillsService } from './table-bills.service';
import { assertShiftStarted } from '../shifts/shift-gate';

export { awaitingMoney, newReference, PAYMENT_TTL_MINUTES };
import {
  ORDER_SELECT,
  orderNotFound,
  toGuestView,
  toOrderView,
  type OrderView,
} from './order-view';

/** Bakong check: at most every 4 s per payment, a few payments per read. */
const BAKONG_MIN_INTERVAL_MS = 4000;
const BAKONG_MAX_PER_READ = 5;
const BAKONG_GRACE_MS = 60_000;

const MAX_CALLBACKS = 500;

type Tx = Prisma.TransactionClient;
type ProviderEvent = Pick<
  ProviderEventDto,
  'eventId' | 'reference' | 'amount' | 'currency' | 'status'
>;
/** Demo payment: pay, fail, or send the same bank event again. */
export type DemoOutcome = 'SUCCESS' | 'FAILED' | 'DUPLICATE';

type OrderMoney = {
  id: string;
  total: number;
  currency: 'USD' | 'KHR';
  tableName: string;
};

/** Text the provider signs (HMAC-SHA256, hex) for a callback. */
export const callbackSigningText = (e: ProviderEvent) =>
  `${e.eventId}|${e.reference}|${e.amount}|${e.currency}|${e.status}`;

/**
 * Money in for orders. The rules (blueprint §09):
 * - every checkout attempt gets its own reference and exact amount;
 * - an order becomes PAID only from a verified provider callback that matches
 *   reference and amount, or from staff collecting the money (audited);
 * - the same provider event is processed once (unique index), duplicates
 *   change nothing;
 * - paid and released to the kitchen happen in one write.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly account: KhqrAccount;
  private readonly webhookSecret: string;
  private readonly demoPayOn: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly branchAccess: BranchAccessService,
    private readonly audit: AuditService,
    private readonly live: LiveEvents,
    config: ConfigService,
    private readonly tableBills: TableBillsService,
    @Optional() private readonly bakong?: BakongClient,
  ) {
    this.account = khqrAccountFrom(config);
    this.webhookSecret = config.get<string>('KHQR_WEBHOOK_SECRET') ?? '';
    this.demoPayOn = config.get<string>('KHQR_DEMO_PAY') === 'true';
  }

  // ---- KHQR attempts

  /**
   * A new KHQR attempt for the order: one reference, one amount, valid for
   * PAYMENT_TTL_MINUTES. Older attempts still pending are cancelled, so only
   * one reference is live at a time.
   */
  async newKhqrAttempt(tx: Tx, order: OrderMoney): Promise<void> {
    await tx.payment.updateMany({
      where: { orderId: order.id, status: PaymentAttemptStatus.PENDING },
      data: { status: PaymentAttemptStatus.CANCELLED },
    });
    const last = await tx.payment.findFirst({
      where: { orderId: order.id },
      orderBy: { attempt: 'desc' },
      select: { attempt: true },
    });
    const reference = newReference('ORD');
    const createdAt = new Date();
    const expiresAt = new Date(
      createdAt.getTime() + PAYMENT_TTL_MINUTES * 60_000,
    );
    const { qr, md5 } = generateKhqr({
      ...this.account,
      currency: order.currency,
      amountMinor: order.total,
      billNumber: reference,
      terminalLabel: order.tableName,
      createdAt,
      expiresAt,
    });
    await tx.payment.create({
      data: {
        orderId: order.id,
        attempt: (last?.attempt ?? 0) + 1,
        reference,
        method: PaymentMethod.KHQR,
        amount: order.total,
        currency: order.currency,
        khqr: qr,
        khqrMd5: md5,
        expiresAt,
        createdAt,
      },
    });
  }

  /**
   * A KHQR past its expiry: a pay-now order becomes EXPIRED (the guest can try
   * again), a pay-later order goes back to UNPAID (staff still collect).
   * Runs before orders are read, instead of a background job.
   */
  async expireStalePayments(
    orderWhere: Prisma.OrderWhereInput = {},
  ): Promise<void> {
    // A QR paid just before its time ran out must count as paid, so ask first.
    await this.confirmWithBakong(orderWhere);
    await this.tableBills.expireStale();
    const stale = await this.prisma.payment.findMany({
      where: {
        status: PaymentAttemptStatus.PENDING,
        expiresAt: { lt: new Date() },
        order: orderWhere,
      },
      take: 200,
      select: {
        id: true,
        expiresAt: true,
        order: {
          select: {
            id: true,
            branchId: true,
            payMode: true,
            paymentStatus: true,
          },
        },
      },
    });
    for (const payment of stale) {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.payment.updateMany({
          where: { id: payment.id, status: PaymentAttemptStatus.PENDING },
          data: { status: PaymentAttemptStatus.EXPIRED },
        });
        if (
          count === 0 ||
          payment.order.paymentStatus !== PaymentStatus.PENDING
        ) {
          return;
        }
        await tx.order.updateMany({
          where: { id: payment.order.id, paymentStatus: PaymentStatus.PENDING },
          data: {
            paymentStatus:
              payment.order.payMode === PayMode.LATER
                ? PaymentStatus.UNPAID
                : PaymentStatus.EXPIRED,
          },
        });
        await tx.orderEvent.create({
          data: {
            orderId: payment.order.id,
            type: OrderEventType.PAYMENT_EXPIRED,
            at: payment.expiresAt ?? new Date(),
          },
        });
      });
      this.live.emit('orders', payment.order.branchId);
    }
  }

  // ---- Bakong check (no callback needed)

  /** When each payment was last asked about, so polling pages do not flood Bakong. */
  private readonly lastBakongCheck = new Map<string, number>();

  /**
   * Asks Bakong whether pending KHQRs were paid (by the QR's MD5). A clear
   * "paid" goes through the same checks as a callback: our account, same
   * reference, exact amount and currency, each bank transaction once.
   */
  private async confirmWithBakong(
    orderWhere: Prisma.OrderWhereInput,
  ): Promise<void> {
    if (!this.bakong?.enabled) return;
    const pending = await this.prisma.payment.findMany({
      where: {
        status: PaymentAttemptStatus.PENDING,
        method: PaymentMethod.KHQR,
        khqrMd5: { not: '' },
        // Paid in the last moments counts too.
        expiresAt: { gt: new Date(Date.now() - BAKONG_GRACE_MS) },
        order: orderWhere,
      },
      orderBy: { createdAt: 'desc' },
      take: BAKONG_MAX_PER_READ,
      select: {
        id: true,
        reference: true,
        amount: true,
        currency: true,
        khqrMd5: true,
      },
    });
    const now = Date.now();
    for (const [id, at] of this.lastBakongCheck) {
      if (now - at > 10 * 60_000) this.lastBakongCheck.delete(id);
    }
    for (const payment of pending) {
      const last = this.lastBakongCheck.get(payment.id) ?? 0;
      if (now - last < BAKONG_MIN_INTERVAL_MS) continue;
      this.lastBakongCheck.set(payment.id, now);
      const paid = await this.bakong.findByMd5(payment.khqrMd5);
      if (!paid) continue;
      if (paid.toAccountId !== this.account.bakongAccountId) {
        this.logger.warn(
          `Bakong: payment ${payment.reference} went to another account`,
        );
        continue;
      }
      // Amount and currency are compared inside, like any callback.
      await this.processProviderEvent({
        eventId: `bakong_${paid.hash}`,
        reference: payment.reference,
        amount: paid.amountMinor,
        currency: paid.currency,
        status: 'SUCCESS',
      });
    }
  }

  // ---- Guest (by tracking token)

  /** The guest's order, with a KHQR past its time shown as expired. */
  async guestOrder(viewTokenHash: string): Promise<OrderView> {
    await this.expireStalePayments({ viewTokenHash });
    return toGuestView(await this.findForGuest(viewTokenHash));
  }

  /** A new KHQR after a failed or expired pay-now payment. */
  async retryForGuest(viewTokenHash: string): Promise<OrderView> {
    await this.expireStalePayments({ viewTokenHash });
    const order = await this.findForGuest(viewTokenHash);
    if (
      order.paymentStatus !== PaymentStatus.FAILED &&
      order.paymentStatus !== PaymentStatus.EXPIRED
    ) {
      return toGuestView(order);
    }
    await this.restartKhqr(order, null);
    return toGuestView(await this.findForGuest(viewTokenHash));
  }

  /** A pay-later guest pays by KHQR from the phone after all. */
  async payNowForGuest(viewTokenHash: string): Promise<OrderView> {
    await this.expireStalePayments({ viewTokenHash });
    const order = await this.findForGuest(viewTokenHash);
    if (order.paymentStatus !== PaymentStatus.UNPAID) return toGuestView(order);
    await this.restartKhqr(order, null);
    return toGuestView(await this.findForGuest(viewTokenHash));
  }

  /**
   * LOCAL DEMO ONLY (KHQR_DEMO_PAY=true): stands in for the guest paying in a
   * banking app. Sends the order's current KHQR through the same callback
   * path a real, verified provider event takes. DUPLICATE sends that same
   * event again, which must change nothing.
   */
  async demoPayForGuest(
    viewTokenHash: string,
    outcome: DemoOutcome,
  ): Promise<{ order: OrderView; result: CallbackResult | null }> {
    const result = await this.demoPay(
      await this.findForGuest(viewTokenHash),
      outcome,
    );
    return {
      order: toGuestView(await this.findForGuest(viewTokenHash)),
      result,
    };
  }

  /** The same demo payment for the counter KHQR popup (staff). */
  async demoPayForStaff(
    orderId: string,
    outcome: DemoOutcome,
    actor: BranchActor,
  ): Promise<{ order: OrderView; result: CallbackResult | null }> {
    const result = await this.demoPay(
      await this.findForStaff(orderId, actor),
      outcome,
    );
    return {
      order: toOrderView(await this.findForStaff(orderId, actor)),
      result,
    };
  }

  private async demoPay(
    order: {
      payments: {
        reference: string;
        amount: number;
        currency: 'USD' | 'KHR';
        status: PaymentAttemptStatus;
      }[];
    },
    outcome: DemoOutcome,
  ): Promise<CallbackResult | null> {
    if (!this.demoPayOn) {
      throw new ServiceUnavailableException({
        code: 'DEMO_PAY_OFF',
        message: 'Demo payments are switched off.',
      });
    }
    const payment = order.payments[0];
    const sendable =
      payment &&
      (outcome === 'DUPLICATE' ||
        payment.status === PaymentAttemptStatus.PENDING);
    if (!sendable) return null;
    const status = outcome === 'FAILED' ? 'FAILED' : 'SUCCESS';
    return this.processProviderEvent({
      eventId: `demo_${payment.reference}_${status}`,
      reference: payment.reference,
      amount: payment.amount,
      currency: payment.currency,
      status,
    });
  }

  // ---- Provider callbacks

  /** POST /webhooks/khqr: authenticate the signature, then process once. */
  async handleWebhook(
    event: ProviderEventDto,
    signature: string | undefined,
  ): Promise<CallbackResult> {
    if (!this.webhookSecret) {
      throw new ServiceUnavailableException({
        code: 'KHQR_WEBHOOK_OFF',
        message: 'KHQR callbacks are not set up.',
      });
    }
    const expected = createHmac('sha256', this.webhookSecret)
      .update(callbackSigningText(event))
      .digest('hex');
    const given = Buffer.from(signature ?? '', 'utf8');
    if (
      given.length !== expected.length ||
      !timingSafeEqual(given, Buffer.from(expected, 'utf8'))
    ) {
      await this.logEvent(
        null,
        event,
        CallbackResult.REJECTED,
        'BAD_SIGNATURE',
      );
      throw new UnauthorizedException({
        code: 'BAD_SIGNATURE',
        message: 'Callback signature is not valid',
      });
    }
    return this.processProviderEvent(event);
  }

  /**
   * The callback decision flow for an authenticated event:
   * match reference and amount → deduplicate → commit in one write.
   */
  async processProviderEvent(event: ProviderEvent): Promise<CallbackResult> {
    const payment = await this.prisma.payment.findUnique({
      where: { reference: event.reference },
      select: {
        id: true,
        amount: true,
        currency: true,
        order: {
          select: {
            id: true,
            branchId: true,
            payMode: true,
            paymentStatus: true,
            kitchenStatus: true,
          },
        },
      },
    });
    if (!payment) {
      // One KHQR for a whole table has its own reference.
      const billResult = await this.tableBills.processProviderEvent(event);
      if (billResult) return billResult;
      return this.logEvent(
        null,
        event,
        CallbackResult.REJECTED,
        'UNKNOWN_REFERENCE',
      );
    }
    if (
      event.amount !== payment.amount ||
      event.currency !== payment.currency
    ) {
      return this.logEvent(
        payment.id,
        event,
        CallbackResult.REJECTED,
        'AMOUNT_MISMATCH',
      );
    }
    const handled = await this.prisma.paymentEvent.findFirst({
      where: { eventId: event.eventId, result: CallbackResult.PROCESSED },
      select: { id: true },
    });
    if (handled) {
      return this.logEvent(
        payment.id,
        event,
        CallbackResult.DUPLICATE,
        'EVENT_ALREADY_HANDLED',
      );
    }
    const { order } = payment;
    if (PAID_STATUSES.includes(order.paymentStatus)) {
      return this.logEvent(
        payment.id,
        event,
        CallbackResult.DUPLICATE,
        'ORDER_ALREADY_PAID',
      );
    }

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const at = new Date();
        if (event.status === 'FAILED') {
          await tx.payment.update({
            where: { id: payment.id },
            data: { status: PaymentAttemptStatus.FAILED },
          });
          await tx.order.update({
            where: { id: order.id },
            data: {
              paymentStatus:
                order.payMode === PayMode.LATER
                  ? PaymentStatus.UNPAID
                  : PaymentStatus.FAILED,
              events: { create: { type: OrderEventType.PAYMENT_FAILED, at } },
            },
          });
          return this.logEvent(
            payment.id,
            event,
            CallbackResult.PROCESSED,
            'PAYMENT_FAILED',
            tx,
          );
        }

        // Only an unpaid order is marked paid: two callbacks at once cannot both win.
        const { count } = await tx.order.updateMany({
          where: { id: order.id, paymentStatus: { notIn: PAID_STATUSES } },
          data: {
            paymentStatus: PaymentStatus.PAID,
            paidAt: at,
            ...(order.kitchenStatus === KitchenStatus.NOT_RELEASED
              ? { kitchenStatus: KitchenStatus.RECEIVED }
              : {}),
          },
        });
        if (count === 0) {
          return this.logEvent(
            payment.id,
            event,
            CallbackResult.DUPLICATE,
            'ORDER_ALREADY_PAID',
            tx,
          );
        }
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: PaymentAttemptStatus.PAID,
            paidAt: at,
            providerEventId: event.eventId,
          },
        });
        // Paid on its own: a table bill still waiting must not take the money again.
        await cancelPendingBillsFor(tx, [order.id]);
        await tx.orderEvent.createMany({
          data: [
            {
              orderId: order.id,
              type: OrderEventType.PAID,
              at,
              amount: payment.amount,
              note: 'KHQR',
            },
            ...(order.kitchenStatus === KitchenStatus.NOT_RELEASED
              ? [{ orderId: order.id, type: OrderEventType.RECEIVED, at }]
              : []),
          ],
        });
        return this.logEvent(
          payment.id,
          event,
          CallbackResult.PROCESSED,
          '',
          tx,
        );
      });
      // Paid (or failed): the dashboards of the branch reload their orders.
      if (result === CallbackResult.PROCESSED)
        this.live.emit('orders', order.branchId);
      return result;
    } catch (error) {
      // The same event processed at the same moment by another request.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return this.logEvent(
          payment.id,
          event,
          CallbackResult.DUPLICATE,
          'EVENT_ALREADY_HANDLED',
        );
      }
      throw error;
    }
  }

  /** Callbacks received for your branches, newest first (Payments page). */
  async listCallbacks(branchId: string | undefined, actor: BranchActor) {
    const scope = await this.branchAccess.branchWhere(
      branchId,
      accessUser(actor),
    );
    // Unmatched callbacks (no payment) belong to no branch: only full-access people see them.
    const allBranches =
      !branchId &&
      (await this.branchAccess.branchIdsOf(accessUser(actor))) === null;
    return this.prisma.paymentEvent.findMany({
      where: allBranches
        ? { OR: [{ payment: { order: scope } }, { paymentId: null }] }
        : { payment: { order: scope } },
      orderBy: { receivedAt: 'desc' },
      take: MAX_CALLBACKS,
      select: {
        id: true,
        eventId: true,
        reference: true,
        amount: true,
        currency: true,
        result: true,
        reason: true,
        receivedAt: true,
      },
    });
  }

  // ---- Staff (signed in)

  /** Staff took the money for a pay-later order: cash, or KHQR on the counter terminal. Audited. */
  async collect(
    orderId: string,
    method: PaymentMethod,
    actor: BranchActor,
    cash: { cashUsd?: number; cashKhr?: number } = {},
  ): Promise<OrderView> {
    const order = await this.findForStaff(orderId, actor);
    if (!awaitingMoney(order)) {
      throw new ConflictException({
        code: 'ORDER_NOT_AWAITING_PAYMENT',
        message: 'This order is not waiting for money.',
      });
    }
    await assertShiftStarted(this.prisma, order.branchId);
    // Cash: the dollars and riel kept, checked against the bill at the shop rate.
    const split =
      method === PaymentMethod.CASH &&
      (cash.cashUsd !== undefined || cash.cashKhr !== undefined)
        ? checkCashSplit(
            order.total,
            cash,
            order.currency,
            await this.rateOf(order.branchId),
          )
        : null;
    await this.prisma.$transaction(async (tx) => {
      const at = new Date();
      const { count } = await tx.order.updateMany({
        where: { id: order.id, paymentStatus: { notIn: PAID_STATUSES } },
        data: {
          paymentStatus: PaymentStatus.PAID,
          paidAt: at,
          ...(order.kitchenStatus === KitchenStatus.NOT_RELEASED
            ? { kitchenStatus: KitchenStatus.RECEIVED }
            : {}),
        },
      });
      if (count === 0) {
        throw new ConflictException({
          code: 'ORDER_ALREADY_PAID',
          message: 'This order was just paid.',
        });
      }
      await tx.payment.updateMany({
        where: { orderId: order.id, status: PaymentAttemptStatus.PENDING },
        data: { status: PaymentAttemptStatus.CANCELLED },
      });
      await cancelPendingBillsFor(tx, [order.id]);
      const last = await tx.payment.findFirst({
        where: { orderId: order.id },
        orderBy: { attempt: 'desc' },
        select: { attempt: true },
      });
      await tx.payment.create({
        data: {
          orderId: order.id,
          attempt: (last?.attempt ?? 0) + 1,
          reference: newReference(
            method === PaymentMethod.CASH ? 'CASH' : 'KHQR',
          ),
          method,
          status: PaymentAttemptStatus.PAID,
          amount: order.total,
          currency: order.currency,
          paidAt: at,
          collectedById: actor.userId,
          ...(split ?? {}),
        },
      });
      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          type: OrderEventType.PAID,
          at,
          actorId: actor.userId,
          amount: order.total,
          note: method,
        },
      });
    });
    this.live.emit('orders', order.branchId);
    await this.audit.record({
      actorId: actor.userId,
      branchId: order.branchId,
      action: 'PAYMENT_COLLECTED',
      target: order.orderNo,
      summary: `${order.total} ${order.currency} minor units · ${method}`,
    });
    return toOrderView(await this.findForStaff(orderId, actor));
  }

  /** Riel per dollar of the branch's shop. */
  private async rateOf(branchId: string): Promise<number> {
    const branch = await this.prisma.branch.findUniqueOrThrow({
      where: { id: branchId },
      select: { shop: { select: { exchangeRate: true } } },
    });
    return branch.shop.exchangeRate;
  }

  /**
   * Counter popup: a KHQR for a pay-later order. A KHQR that is still valid
   * is reused. The order turns PAID only from the verified callback.
   */
  async counterKhqr(orderId: string, actor: BranchActor): Promise<OrderView> {
    await this.expireStalePayments({ id: orderId });
    const order = await this.findForStaff(orderId, actor);
    if (!awaitingMoney(order)) return toOrderView(order);
    await assertShiftStarted(this.prisma, order.branchId);
    const live = order.payments[0];
    const stillValid =
      order.paymentStatus === PaymentStatus.PENDING &&
      live?.status === PaymentAttemptStatus.PENDING &&
      !!live.expiresAt &&
      live.expiresAt.getTime() > Date.now();
    if (!stillValid) await this.restartKhqr(order, actor.userId);
    return toOrderView(await this.findForStaff(orderId, actor));
  }

  /** Counter popup closed before payment: the order is unpaid again. */
  async cancelCounterKhqr(
    orderId: string,
    actor: BranchActor,
  ): Promise<OrderView> {
    const order = await this.findForStaff(orderId, actor);
    if (
      order.payMode === PayMode.LATER &&
      order.paymentStatus === PaymentStatus.PENDING
    ) {
      await this.prisma.$transaction([
        this.prisma.payment.updateMany({
          where: { orderId, status: PaymentAttemptStatus.PENDING },
          data: { status: PaymentAttemptStatus.CANCELLED },
        }),
        this.prisma.order.updateMany({
          where: { id: orderId, paymentStatus: PaymentStatus.PENDING },
          data: { paymentStatus: PaymentStatus.UNPAID },
        }),
      ]);
      this.live.emit('orders', order.branchId);
    }
    return toOrderView(await this.findForStaff(orderId, actor));
  }

  /** Counter popup polls this: the order with any expiry applied. */
  async check(orderId: string, actor: BranchActor): Promise<OrderView> {
    await this.expireStalePayments({ id: orderId });
    return toOrderView(await this.findForStaff(orderId, actor));
  }

  // ---- Helpers

  /** New KHQR attempt and PENDING status, with a NEW_PAYMENT line in the timeline. */
  private async restartKhqr(
    order: {
      id: string;
      branchId: string;
      total: number;
      currency: 'USD' | 'KHR';
      tableName: string;
    },
    actorId: string | null,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await this.newKhqrAttempt(tx, order);
      await tx.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: PaymentStatus.PENDING,
          events: {
            create: { type: OrderEventType.NEW_PAYMENT, actorId, note: 'KHQR' },
          },
        },
      });
    });
    this.live.emit('orders', order.branchId);
  }

  private async findForGuest(viewTokenHash: string) {
    const order = await this.prisma.order.findUnique({
      where: { viewTokenHash },
      select: ORDER_SELECT,
    });
    if (!order) throw orderNotFound();
    return order;
  }

  private async findForStaff(orderId: string, actor: BranchActor) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: ORDER_SELECT,
    });
    if (!order) throw orderNotFound();
    await this.branchAccess.assertBranch(order.branchId, accessUser(actor));
    return order;
  }

  private async logEvent(
    paymentId: string | null,
    event: ProviderEvent,
    result: CallbackResult,
    reason: string,
    db: Tx = this.prisma,
  ): Promise<CallbackResult> {
    await db.paymentEvent.create({
      data: {
        paymentId,
        eventId: event.eventId.slice(0, 100),
        reference: event.reference.slice(0, 64),
        amount: Number.isSafeInteger(event.amount) ? event.amount : 0,
        currency: String(event.currency).slice(0, 3),
        result,
        reason,
      },
    });
    return result;
  }
}

/** A merchant reference: prefix + time + random, unique per attempt (max 25 chars for KHQR). */
