import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CallbackResult,
  KitchenStatus,
  OrderEventType,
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
import { assertShiftStarted } from '../shifts/shift-gate';
import { BakongClient } from './bakong.client';
import { generateKhqr, khqrAccountFrom, type KhqrAccount } from './khqr';
import {
  allocateCashSplit,
  awaitingMoney,
  type CashSplit,
  checkCashSplit,
  newReference,
  PAID_STATUSES,
  PAYMENT_TTL_MINUTES,
} from './payment-rules';

type Tx = Prisma.TransactionClient;
type ProviderEvent = {
  eventId: string;
  reference: string;
  amount: number;
  currency: string;
  status: 'SUCCESS' | 'FAILED';
};

/** At most this many orders on one bill. */
export const MAX_BILL_ORDERS = 50;

const BILL_SELECT = {
  id: true,
  branchId: true,
  tableId: true,
  tableName: true,
  reference: true,
  method: true,
  status: true,
  amount: true,
  currency: true,
  khqr: true,
  khqrMd5: true,
  expiresAt: true,
  paidAt: true,
  createdAt: true,
  orders: {
    select: {
      amount: true,
      order: { select: { id: true, orderNo: true, paymentStatus: true } },
    },
  },
} satisfies Prisma.TableBillSelect;

type BillRow = Prisma.TableBillGetPayload<{ select: typeof BILL_SELECT }>;

/** What the counter screen needs: the QR, the total, and which orders it pays. */
export type TableBillView = {
  id: string;
  branchId: string;
  tableId: string | null;
  tableName: string;
  reference: string;
  method: PaymentMethod;
  status: PaymentAttemptStatus;
  amount: number;
  currency: 'USD' | 'KHR';
  khqr: string;
  expiresAt: Date | null;
  paidAt: Date | null;
  orders: {
    id: string;
    orderNo: string;
    amount: number;
    paymentStatus: PaymentStatus;
  }[];
};

const toView = (bill: BillRow): TableBillView => ({
  id: bill.id,
  branchId: bill.branchId,
  tableId: bill.tableId,
  tableName: bill.tableName,
  reference: bill.reference,
  method: bill.method,
  status: bill.status,
  amount: bill.amount,
  currency: bill.currency,
  khqr: bill.status === PaymentAttemptStatus.PENDING ? bill.khqr : '',
  expiresAt: bill.expiresAt,
  paidAt: bill.paidAt,
  orders: bill.orders.map((o) => ({
    id: o.order.id,
    orderNo: o.order.orderNo,
    amount: o.amount,
    paymentStatus: o.order.paymentStatus,
  })),
});

const billNotFound = () =>
  new NotFoundException({
    code: 'TABLE_BILL_NOT_FOUND',
    message: 'Table bill not found',
  });

/**
 * One payment for several unpaid orders (the guests pay everything as they
 * leave). KHQR: one QR for the total; only the bank's verified confirmation
 * (callback, Bakong check or the local demo) marks the orders paid, all in one
 * write. Cash: staff confirm the money, every order is marked paid at once.
 * Each order still gets its own paid Payment row, so shift closes, refunds and
 * reports keep working per order.
 */
@Injectable()
export class TableBillsService {
  private readonly logger = new Logger(TableBillsService.name);
  private readonly account: KhqrAccount;
  private readonly demoPayOn: boolean;
  /** When each bill was last asked about at Bakong (polling must not flood it). */
  private readonly lastBakongCheck = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly branchAccess: BranchAccessService,
    private readonly audit: AuditService,
    private readonly live: LiveEvents,
    config: ConfigService,
    @Optional() private readonly bakong?: BakongClient,
  ) {
    this.account = khqrAccountFrom(config);
    this.demoPayOn = config.get<string>('KHQR_DEMO_PAY') === 'true';
  }

  // ---- Staff

  /**
   * One KHQR for these unpaid orders. A bill still valid for exactly the same
   * orders is reused, so reopening the popup shows the same QR.
   */
  async createKhqr(
    branchId: string,
    orderIds: string[],
    actor: BranchActor,
  ): Promise<TableBillView> {
    await this.expireStale();
    const orders = await this.payableOrders(branchId, orderIds, actor);
    await assertShiftStarted(this.prisma, branchId);
    const ids = orders.map((o) => o.id).sort();

    const reusable = await this.prisma.tableBill.findFirst({
      where: {
        branchId,
        method: PaymentMethod.KHQR,
        status: PaymentAttemptStatus.PENDING,
        expiresAt: { gt: new Date() },
        orders: { some: { orderId: { in: ids } } },
      },
      orderBy: { createdAt: 'desc' },
      select: BILL_SELECT,
    });
    if (
      reusable &&
      reusable.orders.length === ids.length &&
      reusable.orders.every((o) => ids.includes(o.order.id))
    ) {
      return toView(reusable);
    }

    const amount = orders.reduce((sum, o) => sum + o.total, 0);
    const currency = orders[0].currency;
    const tableName = orders[0].tableName;
    const reference = newReference('BILL');
    const createdAt = new Date();
    const expiresAt = new Date(
      createdAt.getTime() + PAYMENT_TTL_MINUTES * 60_000,
    );
    const { qr, md5 } = generateKhqr({
      ...this.account,
      currency,
      amountMinor: amount,
      billNumber: reference,
      terminalLabel: tableName,
      createdAt,
      expiresAt,
    });

    const bill = await this.prisma.$transaction(async (tx) => {
      // Only one QR may be live for an order: older bills and the orders' own
      // counter KHQRs stop here.
      await tx.tableBill.updateMany({
        where: {
          status: PaymentAttemptStatus.PENDING,
          orders: { some: { orderId: { in: ids } } },
        },
        data: { status: PaymentAttemptStatus.CANCELLED },
      });
      await tx.payment.updateMany({
        where: { orderId: { in: ids }, status: PaymentAttemptStatus.PENDING },
        data: { status: PaymentAttemptStatus.CANCELLED },
      });
      await tx.order.updateMany({
        where: { id: { in: ids }, paymentStatus: PaymentStatus.PENDING },
        data: { paymentStatus: PaymentStatus.UNPAID },
      });
      return tx.tableBill.create({
        data: {
          branchId,
          tableId: orders[0].tableId,
          tableName,
          reference,
          method: PaymentMethod.KHQR,
          amount,
          currency,
          khqr: qr,
          khqrMd5: md5,
          expiresAt,
          createdAt,
          createdById: actor.userId,
          orders: {
            create: orders.map((o) => ({ orderId: o.id, amount: o.total })),
          },
        },
        select: BILL_SELECT,
      });
    });
    this.live.emit('orders', branchId);
    return toView(bill);
  }

  /** Cash for every order at once (staff confirmed the money). Audited. */
  async collectCash(
    branchId: string,
    orderIds: string[],
    actor: BranchActor,
    cash: { cashUsd?: number; cashKhr?: number } = {},
  ): Promise<TableBillView> {
    const orders = await this.payableOrders(branchId, orderIds, actor);
    await assertShiftStarted(this.prisma, branchId);
    const ids = orders.map((o) => o.id);
    const amount = orders.reduce((sum, o) => sum + o.total, 0);
    const at = new Date();
    const reference = newReference('CASH');
    // The dollars and riel kept for the whole bill, checked, then shared out per order.
    const sent = cash.cashUsd !== undefined || cash.cashKhr !== undefined;
    const exchangeRate = sent ? await this.rateOf(branchId) : 0;
    const split = sent
      ? checkCashSplit(amount, cash, orders[0].currency, exchangeRate)
      : null;
    const parts = split
      ? allocateCashSplit(
          orders.map((o) => o.total),
          split,
          orders[0].currency,
          exchangeRate,
        )
      : null;

    const bill = await this.prisma.$transaction(async (tx) => {
      await tx.tableBill.updateMany({
        where: {
          status: PaymentAttemptStatus.PENDING,
          orders: { some: { orderId: { in: ids } } },
        },
        data: { status: PaymentAttemptStatus.CANCELLED },
      });
      for (const [i, order] of orders.entries()) {
        const paid = await this.markOrderPaid(tx, order, {
          at,
          method: PaymentMethod.CASH,
          reference: `${reference}-${order.orderNo}`,
          actorId: actor.userId,
          providerEventId: null,
          cash: parts?.[i] ?? null,
        });
        if (!paid) {
          // Someone else took this order's money a moment ago: nothing is saved.
          throw new ConflictException({
            code: 'ORDER_ALREADY_PAID',
            message: `Order ${order.orderNo} was just paid.`,
          });
        }
      }
      return tx.tableBill.create({
        data: {
          branchId,
          tableId: orders[0].tableId,
          tableName: orders[0].tableName,
          reference,
          method: PaymentMethod.CASH,
          status: PaymentAttemptStatus.PAID,
          amount,
          currency: orders[0].currency,
          paidAt: at,
          createdById: actor.userId,
          orders: {
            create: orders.map((o) => ({ orderId: o.id, amount: o.total })),
          },
        },
        select: BILL_SELECT,
      });
    });
    this.live.emit('orders', branchId);
    await this.audit.record({
      actorId: actor.userId,
      branchId,
      action: 'TABLE_BILL_PAID',
      target: orders[0].tableName || reference,
      summary: `${amount} ${orders[0].currency} minor units · CASH · ${orders.map((o) => o.orderNo).join(', ')}`,
    });
    return toView(bill);
  }

  /** Riel per dollar of the branch's shop. */
  private async rateOf(branchId: string): Promise<number> {
    const branch = await this.prisma.branch.findUniqueOrThrow({
      where: { id: branchId },
      select: { shop: { select: { exchangeRate: true } } },
    });
    return branch.shop.exchangeRate;
  }

  /** The counter popup polls this: expiry applied and Bakong asked. */
  async check(billId: string, actor: BranchActor): Promise<TableBillView> {
    const bill = await this.findForStaff(billId, actor);
    if (bill.status === PaymentAttemptStatus.PENDING) {
      await this.confirmWithBakong(bill);
      await this.expireStale();
    }
    return toView(await this.findForStaff(billId, actor));
  }

  /** Popup closed before payment: this QR stops; the orders stay unpaid. */
  async cancel(billId: string, actor: BranchActor): Promise<TableBillView> {
    const bill = await this.findForStaff(billId, actor);
    if (bill.status === PaymentAttemptStatus.PENDING) {
      await this.prisma.tableBill.updateMany({
        where: { id: bill.id, status: PaymentAttemptStatus.PENDING },
        data: { status: PaymentAttemptStatus.CANCELLED },
      });
    }
    return toView(await this.findForStaff(billId, actor));
  }

  /**
   * LOCAL DEMO ONLY (KHQR_DEMO_PAY=true): stands in for the guest's banking
   * app paying the bill's QR, through the same path a verified callback takes.
   */
  async demoPay(
    billId: string,
    actor: BranchActor,
  ): Promise<{ bill: TableBillView; result: CallbackResult | null }> {
    if (!this.demoPayOn) {
      throw new ServiceUnavailableException({
        code: 'DEMO_PAY_OFF',
        message: 'Demo payments are switched off.',
      });
    }
    const bill = await this.findForStaff(billId, actor);
    const result =
      bill.status === PaymentAttemptStatus.PENDING
        ? await this.processProviderEvent({
            eventId: `demo_${bill.reference}_SUCCESS`,
            reference: bill.reference,
            amount: bill.amount,
            currency: bill.currency,
            status: 'SUCCESS',
          })
        : null;
    return { bill: toView(await this.findForStaff(billId, actor)), result };
  }

  // ---- Bank confirmation

  /**
   * A verified provider event whose reference is a table bill; null when the
   * reference is not a bill (the caller then handles it). Checks: exact amount
   * and currency, each event once, the bill paid once. Every order on the bill
   * that is still unpaid is marked paid in the same write.
   */
  async processProviderEvent(
    event: ProviderEvent,
  ): Promise<CallbackResult | null> {
    const bill = await this.prisma.tableBill.findUnique({
      where: { reference: event.reference },
      select: {
        id: true,
        branchId: true,
        tableName: true,
        reference: true,
        amount: true,
        currency: true,
        status: true,
        method: true,
        createdById: true,
        orders: {
          select: {
            order: {
              select: {
                id: true,
                orderNo: true,
                total: true,
                payMode: true,
                paymentStatus: true,
                kitchenStatus: true,
                currency: true,
              },
            },
          },
        },
      },
    });
    if (!bill || bill.method !== PaymentMethod.KHQR) return null;
    if (event.amount !== bill.amount || event.currency !== bill.currency) {
      return this.logEvent(
        bill.id,
        event,
        CallbackResult.REJECTED,
        'AMOUNT_MISMATCH',
      );
    }
    const handled = await this.prisma.paymentEvent.findFirst({
      where: { eventId: event.eventId, result: CallbackResult.PROCESSED },
      select: { id: true },
    });
    if (handled || bill.status === PaymentAttemptStatus.PAID) {
      return this.logEvent(
        bill.id,
        event,
        CallbackResult.DUPLICATE,
        handled ? 'EVENT_ALREADY_HANDLED' : 'BILL_ALREADY_PAID',
      );
    }

    if (event.status === 'FAILED') {
      await this.prisma.tableBill.updateMany({
        where: { id: bill.id, status: PaymentAttemptStatus.PENDING },
        data: { status: PaymentAttemptStatus.FAILED },
      });
      return this.logEvent(
        bill.id,
        event,
        CallbackResult.PROCESSED,
        'PAYMENT_FAILED',
      );
    }

    const alreadyPaid: string[] = [];
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const at = new Date();
        // The money arrived, so the bill counts as paid even if its QR had
        // expired or was closed: only a bill already paid is skipped.
        const { count } = await tx.tableBill.updateMany({
          where: { id: bill.id, status: { not: PaymentAttemptStatus.PAID } },
          data: {
            status: PaymentAttemptStatus.PAID,
            paidAt: at,
            providerEventId: event.eventId,
          },
        });
        if (count === 0) {
          return this.logEvent(
            bill.id,
            event,
            CallbackResult.DUPLICATE,
            'BILL_ALREADY_PAID',
            tx,
          );
        }
        for (const { order } of bill.orders) {
          const paid = await this.markOrderPaid(tx, order, {
            at,
            method: PaymentMethod.KHQR,
            reference: `${bill.reference}-${order.orderNo}`,
            actorId: null,
            providerEventId: event.eventId,
          });
          if (!paid) alreadyPaid.push(order.orderNo);
        }
        return this.logEvent(
          bill.id,
          event,
          CallbackResult.PROCESSED,
          // Some order was paid another way in between: the guest paid it twice.
          alreadyPaid.length ? 'PARTLY_ALREADY_PAID' : '',
          tx,
        );
      });
      if (result === CallbackResult.PROCESSED) {
        this.live.emit('orders', bill.branchId);
      }
      // Logged under the person who opened the QR (the bank has no staff account).
      if (result === CallbackResult.PROCESSED && bill.createdById) {
        await this.audit.record({
          actorId: bill.createdById,
          branchId: bill.branchId,
          action: 'TABLE_BILL_PAID',
          target: bill.tableName || bill.reference,
          summary: `${bill.amount} ${bill.currency} minor units · KHQR · ${bill.orders.map((o) => o.order.orderNo).join(', ')}${alreadyPaid.length ? ` · already paid before: ${alreadyPaid.join(', ')}` : ''}`,
        });
      }
      return result;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return this.logEvent(
          bill.id,
          event,
          CallbackResult.DUPLICATE,
          'EVENT_ALREADY_HANDLED',
        );
      }
      throw error;
    }
  }

  /** KHQR bills past their time: expired (the orders were never changed, they stay unpaid). */
  async expireStale(): Promise<void> {
    await this.prisma.tableBill.updateMany({
      where: {
        status: PaymentAttemptStatus.PENDING,
        expiresAt: { lt: new Date() },
      },
      data: { status: PaymentAttemptStatus.EXPIRED },
    });
  }

  // ---- Helpers

  /**
   * The orders to put on a bill: all found, in this branch (and yours), at one
   * table (or all at the counter), same currency, and all still waiting for money.
   */
  private async payableOrders(
    branchId: string,
    orderIds: string[],
    actor: BranchActor,
  ) {
    await this.branchAccess.assertBranch(branchId, accessUser(actor));
    const ids = [...new Set(orderIds)];
    if (!ids.length || ids.length > MAX_BILL_ORDERS) {
      throw new BadRequestException({
        code: 'TABLE_BILL_ORDERS',
        message: `Pick 1 to ${MAX_BILL_ORDERS} orders.`,
      });
    }
    const orders = await this.prisma.order.findMany({
      where: { id: { in: ids }, branchId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        orderNo: true,
        tableId: true,
        tableName: true,
        total: true,
        currency: true,
        payMode: true,
        paymentStatus: true,
        kitchenStatus: true,
        clearedAt: true,
      },
    });
    if (orders.length !== ids.length) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Some orders were not found in this branch.',
      });
    }
    if (new Set(orders.map((o) => o.tableId ?? '')).size > 1) {
      throw new BadRequestException({
        code: 'TABLE_BILL_MIXED_TABLES',
        message: 'All orders on one bill must be from the same table.',
      });
    }
    if (new Set(orders.map((o) => o.currency)).size > 1) {
      throw new BadRequestException({
        code: 'TABLE_BILL_MIXED_CURRENCY',
        message: 'All orders on one bill must use the same currency.',
      });
    }
    const notWaiting = orders.filter(
      (o) =>
        !awaitingMoney(o) ||
        o.clearedAt !== null ||
        o.kitchenStatus === KitchenStatus.CANCELLED,
    );
    if (notWaiting.length) {
      throw new ConflictException({
        code: 'ORDER_NOT_AWAITING_PAYMENT',
        message: `Not waiting for money: ${notWaiting.map((o) => o.orderNo).join(', ')}.`,
      });
    }
    return orders;
  }

  /**
   * Marks one order paid inside a bill's write, like a single payment does:
   * releases it to the kitchen if it was held, closes its pending QRs, adds a
   * paid Payment row and a PAID line in its timeline. False if it was already paid.
   */
  private async markOrderPaid(
    tx: Tx,
    order: {
      id: string;
      total: number;
      currency: 'USD' | 'KHR';
      kitchenStatus: KitchenStatus;
    },
    paid: {
      at: Date;
      method: PaymentMethod;
      reference: string;
      actorId: string | null;
      providerEventId: string | null;
      /** Cash only: the dollars and riel this order's payment left in the drawer. */
      cash?: CashSplit | null;
    },
  ): Promise<boolean> {
    const release = order.kitchenStatus === KitchenStatus.NOT_RELEASED;
    const { count } = await tx.order.updateMany({
      where: { id: order.id, paymentStatus: { notIn: PAID_STATUSES } },
      data: {
        paymentStatus: PaymentStatus.PAID,
        paidAt: paid.at,
        ...(release ? { kitchenStatus: KitchenStatus.RECEIVED } : {}),
      },
    });
    if (count === 0) return false;
    await tx.payment.updateMany({
      where: { orderId: order.id, status: PaymentAttemptStatus.PENDING },
      data: { status: PaymentAttemptStatus.CANCELLED },
    });
    const last = await tx.payment.findFirst({
      where: { orderId: order.id },
      orderBy: { attempt: 'desc' },
      select: { attempt: true },
    });
    await tx.payment.create({
      data: {
        orderId: order.id,
        attempt: (last?.attempt ?? 0) + 1,
        reference: paid.reference.slice(0, 64),
        method: paid.method,
        status: PaymentAttemptStatus.PAID,
        amount: order.total,
        currency: order.currency,
        paidAt: paid.at,
        providerEventId: paid.providerEventId,
        ...(paid.cash ?? {}),
        collectedById: paid.actorId,
      },
    });
    await tx.orderEvent.createMany({
      data: [
        {
          orderId: order.id,
          type: OrderEventType.PAID,
          at: paid.at,
          actorId: paid.actorId,
          amount: order.total,
          note: `${paid.method} · table bill`,
        },
        ...(release
          ? [{ orderId: order.id, type: OrderEventType.RECEIVED, at: paid.at }]
          : []),
      ],
    });
    return true;
  }

  /** Asks Bakong (by the QR's MD5) whether this bill was paid; at most every 4 s. */
  private async confirmWithBakong(bill: BillRow): Promise<void> {
    if (!this.bakong?.enabled || !bill.khqrMd5) return;
    const now = Date.now();
    if (now - (this.lastBakongCheck.get(bill.id) ?? 0) < 4000) return;
    this.lastBakongCheck.set(bill.id, now);
    for (const [id, at] of this.lastBakongCheck) {
      if (now - at > 10 * 60_000) this.lastBakongCheck.delete(id);
    }
    const paid = await this.bakong.findByMd5(bill.khqrMd5);
    if (!paid) return;
    if (paid.toAccountId !== this.account.bakongAccountId) {
      this.logger.warn(
        `Bakong: bill ${bill.reference} went to another account`,
      );
      return;
    }
    await this.processProviderEvent({
      eventId: `bakong_${paid.hash}`,
      reference: bill.reference,
      amount: paid.amountMinor,
      currency: paid.currency,
      status: 'SUCCESS',
    });
  }

  private async findForStaff(billId: string, actor: BranchActor) {
    const bill = await this.prisma.tableBill.findUnique({
      where: { id: billId },
      select: BILL_SELECT,
    });
    if (!bill) throw billNotFound();
    await this.branchAccess.assertBranch(bill.branchId, accessUser(actor));
    return bill;
  }

  private async logEvent(
    tableBillId: string,
    event: ProviderEvent,
    result: CallbackResult,
    reason: string,
    db: Tx = this.prisma,
  ): Promise<CallbackResult> {
    await db.paymentEvent.create({
      data: {
        paymentId: null,
        tableBillId,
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
