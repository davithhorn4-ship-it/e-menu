import { ConflictException, Injectable } from '@nestjs/common';
import { KitchenStatus, OrderEventType, PaymentStatus } from '@prisma/client';

import type { Observable } from 'rxjs';
import { type LiveChange, LiveEvents } from 'src/common/live/live-events';
import { AuditService } from 'src/modules/audit/audit.service';
import {
  accessUser,
  BranchAccessService,
  type BranchActor,
} from 'src/modules/branches/branch-access.service';
import { PrismaService } from 'src/prisma/prisma.service';
import { ListOrdersQueryDto } from './dto/list-orders-query.dto';
import {
  KitchenStatusDto,
  KitchenTicketDto,
  RefundDto,
} from './dto/order-action.dto';
import {
  ORDER_SELECT,
  orderNotFound,
  toOrderView,
  type OrderView,
} from './order-view';
import { PaymentsService } from './payments.service';

/** Most orders one list returns. Reports ask for at most 90 days. */
export const MAX_ORDERS = 5000;

const PAID_STATUSES: PaymentStatus[] = [
  PaymentStatus.PAID,
  PaymentStatus.PART_REFUNDED,
  PaymentStatus.REFUNDED,
];
const CLOSED: KitchenStatus[] = [KitchenStatus.SERVED, KitchenStatus.CANCELLED];
/** The kitchen steps, one at a time (cancel is allowed from any open step). */
const KITCHEN_FLOW: KitchenStatus[] = [
  KitchenStatus.RECEIVED,
  KitchenStatus.PREPARING,
  KitchenStatus.READY,
  KitchenStatus.SERVED,
];

/**
 * Orders of the branches a person works in: the lists (live board, all
 * orders, reports) and what staff do to an order after it was placed: clear
 * the table, refund, print the kitchen ticket, change the kitchen status.
 * Money in is PaymentsService; placing orders is CheckoutService.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly branchAccess: BranchAccessService,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
    private readonly live: LiveEvents,
  ) {}

  async list(
    query: ListOrdersQueryDto,
    actor: BranchActor,
  ): Promise<OrderView[]> {
    const scope = await this.branchAccess.branchWhere(
      query.branchId,
      accessUser(actor),
    );
    // Staff screens also see a KHQR that ran out while nobody had the order open.
    await this.payments.expireStalePayments(scope);
    const rows = await this.prisma.order.findMany({
      where: {
        ...scope,
        createdAt: {
          ...(query.from ? { gte: new Date(query.from) } : {}),
          ...(query.to ? { lt: new Date(query.to) } : {}),
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: MAX_ORDERS,
      select: ORDER_SELECT,
    });
    return rows.map(toOrderView);
  }

  /** Order changes in the branches you work in (or the one asked for), for the live stream. */
  async changes(
    branchId: string | undefined,
    actor: BranchActor,
  ): Promise<Observable<LiveChange>> {
    const scope = await this.branchAccess.branchWhere(
      branchId,
      accessUser(actor),
    );
    const branchIds =
      typeof scope.branchId === 'string' ? [scope.branchId] : scope.branchId.in;
    return this.live.watch('orders', branchIds);
  }

  async get(id: string, actor: BranchActor): Promise<OrderView> {
    await this.payments.expireStalePayments({ id });
    return toOrderView(await this.find(id, actor));
  }

  /**
   * The guests left: close a paid order (Paid → Clear). An unpaid or pending
   * order cannot be cleared; its money must be collected first. Audited.
   */
  async clear(id: string, actor: BranchActor): Promise<OrderView> {
    const order = await this.find(id, actor);
    const { count } = await this.prisma.order.updateMany({
      where: {
        id,
        paymentStatus: { in: PAID_STATUSES },
        kitchenStatus: { notIn: CLOSED },
      },
      data: { kitchenStatus: KitchenStatus.SERVED, clearedAt: new Date() },
    });
    if (count === 0) {
      throw new ConflictException({
        code: 'ORDER_NOT_CLEARABLE',
        message: 'Only a paid order that is still open can be cleared.',
      });
    }
    await this.prisma.orderEvent.create({
      data: {
        orderId: id,
        type: OrderEventType.CLEARED,
        actorId: actor.userId,
      },
    });
    await this.audit.record({
      actorId: actor.userId,
      branchId: order.branchId,
      action: 'ORDER_CLEARED',
      target: order.orderNo,
      summary: order.tableName,
    });
    this.live.emit('orders', order.branchId);
    return toOrderView(await this.find(id, actor));
  }

  /**
   * Gives money back. Never edits the original payment: a refund row is added
   * and the order's refunded amount grows (never past its total). Audited.
   */
  async refund(
    id: string,
    dto: RefundDto,
    actor: BranchActor,
  ): Promise<OrderView> {
    const order = await this.find(id, actor);
    const reason = dto.reason.trim();
    const paid =
      order.paymentStatus === PaymentStatus.PAID ||
      order.paymentStatus === PaymentStatus.PART_REFUNDED;
    const refunded = order.refundedAmount + dto.amount;
    if (!paid || refunded > order.total) {
      throw new ConflictException({
        code: 'REFUND_NOT_ALLOWED',
        message:
          'Only a paid order can be refunded, up to what is left of its total.',
      });
    }
    await this.prisma.$transaction(async (tx) => {
      // Only if nobody refunded since we read the order: two refunds at once
      // cannot both pass the check above.
      const { count } = await tx.order.updateMany({
        where: { id, refundedAmount: order.refundedAmount },
        data: {
          refundedAmount: refunded,
          paymentStatus:
            refunded >= order.total
              ? PaymentStatus.REFUNDED
              : PaymentStatus.PART_REFUNDED,
        },
      });
      if (count === 0) {
        throw new ConflictException({
          code: 'ORDER_CHANGED',
          message: 'The order just changed. Reload and try again.',
        });
      }
      const paidPayment = await tx.payment.findFirst({
        where: { orderId: id, status: 'PAID' },
        orderBy: { attempt: 'desc' },
        select: { id: true },
      });
      await tx.refund.create({
        data: {
          orderId: id,
          amount: dto.amount,
          reason,
          paymentId: paidPayment?.id ?? null,
          createdById: actor.userId,
        },
      });
      await tx.orderEvent.create({
        data: {
          orderId: id,
          type: OrderEventType.REFUNDED,
          actorId: actor.userId,
          amount: dto.amount,
          note: reason,
        },
      });
    });
    await this.audit.record({
      actorId: actor.userId,
      branchId: order.branchId,
      action: 'REFUND',
      target: order.orderNo,
      summary: `${dto.amount} ${order.currency} minor units (${reason})`,
    });
    this.live.emit('orders', order.branchId);
    return toOrderView(await this.find(id, actor));
  }

  /**
   * Claim the right to print the kitchen ticket. The first claim wins, so two
   * printer stations never print the same new order; a reprint (force) always
   * succeeds. With startPreparing, printing moves the order to Preparing.
   */
  async claimTicket(
    id: string,
    dto: KitchenTicketDto,
    actor: BranchActor,
  ): Promise<OrderView> {
    const order = await this.find(id, actor);
    if (order.kitchenStatus === KitchenStatus.NOT_RELEASED) {
      throw new ConflictException({
        code: 'NOT_IN_KITCHEN',
        message: 'This order has not reached the kitchen yet.',
      });
    }
    const firstPrint = !order.kitchenPrintedAt;
    if (!firstPrint && !dto.force) {
      throw new ConflictException({
        code: 'TICKET_ALREADY_PRINTED',
        message: 'The ticket was already printed.',
      });
    }
    const now = new Date();
    const startCooking =
      !!dto.startPreparing &&
      firstPrint &&
      order.kitchenStatus === KitchenStatus.RECEIVED;
    const { count } = await this.prisma.order.updateMany({
      // The first claim only succeeds while nobody printed it yet.
      where: { id, ...(dto.force ? {} : { kitchenPrintedAt: null }) },
      data: {
        printCount: { increment: 1 },
        ...(firstPrint ? { kitchenPrintedAt: now } : {}),
        ...(startCooking ? { kitchenStatus: KitchenStatus.PREPARING } : {}),
      },
    });
    if (count === 0) {
      throw new ConflictException({
        code: 'TICKET_ALREADY_PRINTED',
        message: 'Another station just printed it.',
      });
    }
    await this.prisma.orderEvent.createMany({
      data: [
        {
          orderId: id,
          type: OrderEventType.TICKET_PRINTED,
          actorId: actor.userId,
          at: now,
          note: dto.force ? 'reprint' : '',
        },
        ...(startCooking
          ? [
              {
                orderId: id,
                type: OrderEventType.PREPARING,
                actorId: actor.userId,
                at: now,
              },
            ]
          : []),
      ],
    });
    this.live.emit('orders', order.branchId);
    return toOrderView(await this.find(id, actor));
  }

  /** One kitchen step forward, or cancel. Audited. */
  async changeKitchenStatus(
    id: string,
    dto: KitchenStatusDto,
    actor: BranchActor,
  ): Promise<OrderView> {
    const order = await this.find(id, actor);
    const from = order.kitchenStatus;
    const allowed =
      from !== KitchenStatus.NOT_RELEASED &&
      !CLOSED.includes(from) &&
      (dto.status === KitchenStatus.CANCELLED ||
        KITCHEN_FLOW.indexOf(dto.status) === KITCHEN_FLOW.indexOf(from) + 1);
    if (!allowed) {
      throw new ConflictException({
        code: 'KITCHEN_STEP_NOT_ALLOWED',
        message: `An order in ${from} cannot move to ${dto.status}.`,
      });
    }
    const { count } = await this.prisma.order.updateMany({
      where: { id, kitchenStatus: from },
      data: {
        kitchenStatus: dto.status,
        ...(CLOSED.includes(dto.status) ? { clearedAt: new Date() } : {}),
      },
    });
    if (count === 0) {
      throw new ConflictException({
        code: 'ORDER_CHANGED',
        message: 'The order just changed. Reload and try again.',
      });
    }
    await this.prisma.orderEvent.create({
      data: {
        orderId: id,
        type: dto.status,
        actorId: actor.userId,
        note: dto.note ?? '',
      },
    });
    await this.audit.record({
      actorId: actor.userId,
      branchId: order.branchId,
      action: 'KITCHEN_STATUS',
      target: order.orderNo,
      summary: `${from} → ${dto.status}`,
    });
    this.live.emit('orders', order.branchId);
    return toOrderView(await this.find(id, actor));
  }

  /** An order of a branch the person works in. */
  private async find(id: string, actor: BranchActor) {
    const row = await this.prisma.order.findUnique({
      where: { id },
      select: ORDER_SELECT,
    });
    if (!row) throw orderNotFound();
    await this.branchAccess.assertBranch(row.branchId, accessUser(actor));
    return row;
  }
}
