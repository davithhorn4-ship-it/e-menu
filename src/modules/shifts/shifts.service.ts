import { Injectable } from '@nestjs/common';
import {
  KitchenStatus,
  PayMode,
  PaymentAttemptStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from '@prisma/client';

import { AuditService } from 'src/modules/audit/audit.service';
import {
  accessUser,
  BranchAccessService,
  type BranchActor,
} from 'src/modules/branches/branch-access.service';
import { ShopContextService } from 'src/modules/shops/shop-context.service';
import { PrismaService } from 'src/prisma/prisma.service';
import { cashCountInBase, cleanCashCount, noteTotal } from './cash-count';
import { CloseShiftDto, ListShiftClosesQueryDto } from './dto/shift-close.dto';
import { type ShiftSummary, summarizeShift } from './shift-summary';

const PAID_STATUSES = [
  PaymentStatus.PAID,
  PaymentStatus.PART_REFUNDED,
  PaymentStatus.REFUNDED,
];
const MAX_CLOSES = 500;

/** Works for both the client and a transaction. */
type Db = Prisma.TransactionClient;

const CLOSE_SELECT = {
  id: true,
  branchId: true,
  closeNo: true,
  openedAt: true,
  closedAt: true,
  closedByName: true,
  currency: true,
  openingCash: true,
  expectedCash: true,
  countedCash: true,
  difference: true,
  cashCount: true,
  countedUsd: true,
  countedKhr: true,
  exchangeRate: true,
  bankExpected: true,
  bankReported: true,
  bankDifference: true,
  paidOrders: true,
  gross: true,
  tax: true,
  service: true,
  cashSales: true,
  khqrSales: true,
  refunds: true,
  cashRefunds: true,
  net: true,
  collected: true,
  unpaidOrders: true,
  unpaidTotal: true,
  note: true,
  createdAt: true,
  orders: { select: { id: true } },
} satisfies Prisma.ShiftCloseSelect;

type CloseRow = Prisma.ShiftCloseGetPayload<{ select: typeof CLOSE_SELECT }>;

/** A close as the dashboard reads it: the ids of the orders it counted, not the rows. */
export type ShiftCloseView = Omit<CloseRow, 'orders'> & { orderIds: string[] };

const toView = ({ orders, ...close }: CloseRow): ShiftCloseView => ({
  ...close,
  orderIds: orders.map((o) => o.id),
});

export type OpenShiftView = {
  branchId: string;
  openedAt: Date;
  /** The last close's opening cash, as a starting point for the form. */
  suggestedOpeningCash: number;
  summary: ShiftSummary;
  lastClose: ShiftCloseView | null;
};

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};

/**
 * Close day / shift (Z report). The open shift runs from the last close of
 * the branch (or the start of today) until now. Closing it counts the money
 * from paid orders and refunds on the server, compares the counted drawer and
 * the bank app, and freezes the result. Later refunds never change a close.
 */
@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shops: ShopContextService,
    private readonly branchAccess: BranchAccessService,
    private readonly audit: AuditService,
  ) {}

  async current(branchId: string, actor: BranchActor): Promise<OpenShiftView> {
    await this.branchAccess.assertBranch(branchId, accessUser(actor));
    const lastClose = await this.lastCloseOf(this.prisma, branchId);
    const openedAt = lastClose?.closedAt ?? startOfToday();
    return {
      branchId,
      openedAt,
      suggestedOpeningCash: lastClose?.openingCash ?? 0,
      summary: await this.summarize(
        this.prisma,
        branchId,
        openedAt,
        new Date(),
      ),
      lastClose: lastClose ? toView(lastClose) : null,
    };
  }

  async close(dto: CloseShiftDto, actor: BranchActor): Promise<ShiftCloseView> {
    await this.branchAccess.assertBranch(dto.branchId, accessUser(actor));
    const shopId = await this.shops.currentShopId();
    const [shop, user] = await Promise.all([
      this.prisma.shop.findUniqueOrThrow({
        where: { id: shopId },
        select: { baseCurrency: true, exchangeRate: true },
      }),
      this.prisma.user.findUnique({
        where: { id: actor.userId },
        select: { fullName: true, email: true },
      }),
    ]);

    const close = await this.prisma.$transaction(async (tx) => {
      // Taking the next number locks the branch row, so two closes of the
      // same branch run one after the other and never count an order twice.
      const branch = await tx.branch.update({
        where: { id: dto.branchId },
        data: { closeSeq: { increment: 1 } },
        select: { closeSeq: true, orderPrefix: true },
      });
      const lastClose = await this.lastCloseOf(tx, dto.branchId);
      const openedAt = lastClose?.closedAt ?? startOfToday();
      const closedAt = new Date();
      const summary = await this.summarize(
        tx,
        dto.branchId,
        openedAt,
        closedAt,
      );

      // The drawer total is added up here from the note counts.
      const cashCount = cleanCashCount(dto.cashCount);
      const countedCash = cashCountInBase(
        cashCount,
        shop.baseCurrency,
        shop.exchangeRate,
      );
      const expectedCash =
        dto.openingCash + summary.cashSales - summary.cashRefunds;
      // KHQR money goes to the bank, not the drawer: check it against the bank app.
      const bankExpected =
        summary.khqrSales - (summary.refunds - summary.cashRefunds);
      const bankReported = dto.bankReported ?? null;
      const { orderIds, ...totals } = summary;

      const row = await tx.shiftClose.create({
        data: {
          ...totals,
          branchId: dto.branchId,
          closeNo: `Z-${branch.orderPrefix}-${String(branch.closeSeq).padStart(4, '0')}`,
          openedAt,
          closedAt,
          closedById: actor.userId,
          closedByName: user?.fullName || user?.email || '',
          currency: shop.baseCurrency,
          openingCash: dto.openingCash,
          expectedCash,
          countedCash,
          difference: countedCash - expectedCash,
          cashCount,
          countedUsd: noteTotal(cashCount.USD, 'USD'),
          countedKhr: noteTotal(cashCount.KHR, 'KHR'),
          exchangeRate: shop.exchangeRate,
          bankExpected,
          bankReported,
          bankDifference:
            bankReported === null ? null : bankReported - bankExpected,
          note: dto.note ?? '',
          orders: { connect: orderIds.map((id) => ({ id })) },
        },
        select: CLOSE_SELECT,
      });
      return toView(row);
    });

    await this.audit.record({
      actorId: actor.userId,
      branchId: close.branchId,
      action: 'SHIFT_CLOSED',
      target: close.closeNo,
      summary: `collected ${close.collected}, cash difference ${close.difference}${
        close.bankDifference === null
          ? ''
          : `, bank difference ${close.bankDifference}`
      } (${close.currency} minor units)`,
    });
    return close;
  }

  /** Closes of your branches, newest first. */
  async list(
    query: ListShiftClosesQueryDto,
    actor: BranchActor,
  ): Promise<ShiftCloseView[]> {
    const rows = await this.prisma.shiftClose.findMany({
      where: {
        ...(await this.branchAccess.branchWhere(
          query.branchId,
          accessUser(actor),
        )),
        closedAt: {
          ...(query.from ? { gte: new Date(query.from) } : {}),
          ...(query.to ? { lte: new Date(query.to) } : {}),
        },
      },
      orderBy: { closedAt: 'desc' },
      take: MAX_CLOSES,
      select: CLOSE_SELECT,
    });
    return rows.map(toView);
  }

  private lastCloseOf(db: Db, branchId: string) {
    return db.shiftClose.findFirst({
      where: { branchId },
      orderBy: { closedAt: 'desc' },
      select: CLOSE_SELECT,
    });
  }

  /** The money of one branch between `from` and `to`, read from the orders. */
  private async summarize(
    db: Db,
    branchId: string,
    from: Date,
    to: Date,
  ): Promise<ShiftSummary> {
    const paidPayment = {
      where: { status: PaymentAttemptStatus.PAID },
      orderBy: { attempt: 'desc' as const },
      take: 1,
      select: { method: true },
    };
    const [paid, refunds, unpaid] = await Promise.all([
      db.order.findMany({
        where: {
          branchId,
          paymentStatus: { in: PAID_STATUSES },
          paidAt: { gte: from, lt: to },
        },
        select: {
          id: true,
          subtotal: true,
          tax: true,
          service: true,
          total: true,
          payments: paidPayment,
        },
      }),
      db.refund.findMany({
        where: { order: { branchId }, createdAt: { gte: from, lt: to } },
        select: { amount: true, order: { select: { payments: paidPayment } } },
      }),
      db.order.findMany({
        where: {
          branchId,
          payMode: PayMode.LATER,
          paymentStatus: { notIn: PAID_STATUSES },
          kitchenStatus: {
            notIn: [KitchenStatus.SERVED, KitchenStatus.CANCELLED],
          },
          createdAt: { lt: to },
        },
        select: { total: true },
      }),
    ]);
    const methodOf = (payments: { method: PaymentMethod }[]) =>
      payments[0]?.method ?? PaymentMethod.KHQR;
    return summarizeShift(
      paid.map(({ payments, ...o }) => ({ ...o, method: methodOf(payments) })),
      refunds.map((r) => ({
        amount: r.amount,
        method: methodOf(r.order.payments),
      })),
      unpaid,
    );
  }
}
