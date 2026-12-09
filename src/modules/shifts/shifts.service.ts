import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CashMovementKind,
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
import {
  cleanCashCount,
  movementTotals,
  noteTotal,
  totalsInBase,
  cashDifference,
} from './cash-count';
import { CreateCashMovementDto } from './dto/cash-movement.dto';
import { CloseShiftDto, ListShiftClosesQueryDto } from './dto/shift-close.dto';
import { ShiftStartDto, UpdateShiftStartDto } from './dto/shift-start.dto';
import {
  shiftWindowStart,
  type ShiftSummary,
  summarizeShift,
} from './shift-summary';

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
  cashSalesUsd: true,
  cashSalesKhr: true,
  khqrSales: true,
  refunds: true,
  cashRefunds: true,
  cashIn: true,
  cashOut: true,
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

const START_SELECT = {
  id: true,
  branchId: true,
  openedById: true,
  openedByName: true,
  workShift: true,
  workShiftName: true,
  openingCash: true,
  currency: true,
  openedAt: true,
} satisfies Prisma.ShiftStartSelect;

export type ShiftStartView = Prisma.ShiftStartGetPayload<{
  select: typeof START_SELECT;
}>;

const MOVEMENT_SELECT = {
  id: true,
  branchId: true,
  kind: true,
  amount: true,
  currency: true,
  reason: true,
  createdById: true,
  createdByName: true,
  createdAt: true,
} satisfies Prisma.CashMovementSelect;

export type CashMovementView = Prisma.CashMovementGetPayload<{
  select: typeof MOVEMENT_SELECT;
}>;

export type OpenShiftView = {
  branchId: string;
  openedAt: Date;
  /** The recorded opening cash of the open shift; 0 until someone opens the drawer. */
  suggestedOpeningCash: number;
  /** Who opened this branch's drawer since the last close, and with how much. Null: nobody yet. */
  shiftStart: ShiftStartView | null;
  summary: ShiftSummary;
  /** Cash put into / taken out of the drawer in this shift, newest first. */
  cashMovements: CashMovementView[];
  cashIn: number;
  cashOut: number;
  lastClose: ShiftCloseView | null;
};

/**
 * Close day / shift (Z report). The open shift runs from the last close of
 * the branch (with none yet: the start of the day its drawer was opened, else
 * of today) until now. Closing it counts the money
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
    const shiftStart = await this.openStartOf(
      this.prisma,
      branchId,
      lastClose?.closedAt ?? null,
    );
    const now = new Date();
    const openedAt = shiftWindowStart(
      lastClose?.closedAt,
      shiftStart?.openedAt,
      now,
    );
    const cashMovements = await this.movementsOf(
      this.prisma,
      branchId,
      openedAt,
      now,
    );
    return {
      branchId,
      openedAt,
      cashMovements,
      ...movementTotals(cashMovements),
      // Only this shift's own opening cash: after a close nothing is in the drawer until the next opening.
      suggestedOpeningCash: shiftStart?.openingCash ?? 0,
      shiftStart,
      summary: await this.summarize(this.prisma, branchId, openedAt, now),
      lastClose: lastClose ? toView(lastClose) : null,
    };
  }

  /**
   * Open the branch's drawer. One drawer per branch: the first person after
   * the last close records the opening cash; anyone later gets that same
   * opening back (`alreadyOpen`) and nothing new is saved.
   */
  async start(
    dto: ShiftStartDto,
    actor: BranchActor,
  ): Promise<ShiftStartView & { alreadyOpen: boolean }> {
    await this.branchAccess.assertBranch(dto.branchId, accessUser(actor));
    const shopId = await this.shops.currentShopId();
    const [shop, user] = await Promise.all([
      this.prisma.shop.findUniqueOrThrow({
        where: { id: shopId },
        select: { baseCurrency: true },
      }),
      this.prisma.user.findUnique({
        where: { id: actor.userId },
        select: {
          fullName: true,
          workShift: true,
          staffShift: { select: { name: true } },
        },
      }),
    ]);
    const { row, alreadyOpen } = await this.prisma.$transaction(async (tx) => {
      // Lock the branch row (as close() does) so two people opening at once save one start.
      await tx.$queryRaw`SELECT id FROM branches WHERE id = ${dto.branchId} FOR UPDATE`;
      const lastClose = await this.lastCloseOf(tx, dto.branchId);
      const open = await this.openStartOf(
        tx,
        dto.branchId,
        lastClose?.closedAt ?? null,
      );
      if (open) return { row: open, alreadyOpen: true };
      const created = await tx.shiftStart.create({
        data: {
          branchId: dto.branchId,
          openedById: actor.userId,
          openedByName: user?.fullName ?? '',
          workShift: user?.workShift ?? null,
          workShiftName: user?.staffShift?.name ?? null,
          openingCash: dto.openingCash,
          currency: shop.baseCurrency,
        },
        select: START_SELECT,
      });
      return { row: created, alreadyOpen: false };
    });
    if (alreadyOpen) return { ...row, alreadyOpen };
    await this.audit.record({
      actorId: actor.userId,
      branchId: dto.branchId,
      action: 'SHIFT_STARTED',
      target: row.id,
      summary: `opening cash ${row.openingCash} ${row.currency}`,
    });
    return { ...row, alreadyOpen };
  }

  /**
   * Correct the opening cash of the branch's open shift (a typing mistake at
   * sign-in). A shift that is already closed is frozen and cannot change.
   */
  async updateStart(
    id: string,
    dto: UpdateShiftStartDto,
    actor: BranchActor,
  ): Promise<ShiftStartView> {
    const found = await this.prisma.shiftStart.findUnique({
      where: { id },
      select: { branchId: true },
    });
    if (!found) {
      throw new NotFoundException({
        code: 'SHIFT_START_NOT_FOUND',
        message: 'This shift opening does not exist',
      });
    }
    await this.branchAccess.assertBranch(found.branchId, accessUser(actor));
    const { before, after } = await this.prisma.$transaction(async (tx) => {
      // Same lock as start() and close(): a close cannot slip in between the check and the update.
      await tx.$queryRaw`SELECT id FROM branches WHERE id = ${found.branchId} FOR UPDATE`;
      const lastClose = await this.lastCloseOf(tx, found.branchId);
      const open = await this.openStartOf(
        tx,
        found.branchId,
        lastClose?.closedAt ?? null,
      );
      if (open?.id !== id) {
        throw new ConflictException({
          code: 'SHIFT_ALREADY_CLOSED',
          message:
            'This shift is closed; its opening cash can no longer change',
        });
      }
      const updated = await tx.shiftStart.update({
        where: { id },
        data: { openingCash: dto.openingCash },
        select: START_SELECT,
      });
      return { before: open, after: updated };
    });
    await this.audit.record({
      actorId: actor.userId,
      branchId: after.branchId,
      action: 'SHIFT_START_UPDATED',
      target: after.id,
      summary: `opening cash ${before.openingCash} -> ${after.openingCash} ${after.currency}`,
    });
    return after;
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
      const closedAt = new Date();
      // The drawer's opening cash is what was recorded when the shift opened; the
      // typed amount only counts when nobody opened the drawer in the app.
      const shiftStart = await this.openStartOf(
        tx,
        dto.branchId,
        lastClose?.closedAt ?? null,
      );
      const openedAt = shiftWindowStart(
        lastClose?.closedAt,
        shiftStart?.openedAt,
        closedAt,
      );
      const openingCash = shiftStart?.openingCash ?? dto.openingCash;
      const summary = await this.summarize(
        tx,
        dto.branchId,
        openedAt,
        closedAt,
      );

      // The drawer: either the two typed totals (dollars and riel) or the
      // note counts, added up here. Typed totals win when either is sent.
      const typed =
        dto.countedUsd !== undefined || dto.countedKhr !== undefined;
      const cashCount = typed
        ? { USD: {}, KHR: {} }
        : cleanCashCount(dto.cashCount);
      const countedUsd = typed
        ? (dto.countedUsd ?? 0)
        : noteTotal(cashCount.USD, 'USD');
      const countedKhr = typed
        ? (dto.countedKhr ?? 0)
        : noteTotal(cashCount.KHR, 'KHR');
      const countedCash = totalsInBase(
        countedUsd,
        countedKhr,
        shop.baseCurrency,
        shop.exchangeRate,
      );
      // Cash put in or taken out of the drawer during the shift (not sales).
      const { cashIn, cashOut } = movementTotals(
        await this.movementsOf(tx, dto.branchId, openedAt, closedAt),
      );
      const expectedCash =
        openingCash +
        summary.cashSales -
        summary.cashRefunds +
        cashIn -
        cashOut;
      // KHQR money goes to the bank, not the drawer: check it against the bank app.
      const bankExpected =
        summary.khqrSales - (summary.refunds - summary.cashRefunds);
      const bankReported = dto.bankReported ?? null;
      const { orderIds, ...totals } = summary;

      const row = await tx.shiftClose.create({
        data: {
          ...totals,
          cashIn,
          cashOut,
          branchId: dto.branchId,
          closeNo: `Z-${branch.orderPrefix}-${String(branch.closeSeq).padStart(4, '0')}`,
          openedAt,
          closedAt,
          closedById: actor.userId,
          closedByName: user?.fullName || user?.email || '',
          currency: shop.baseCurrency,
          openingCash,
          expectedCash,
          countedCash,
          difference: cashDifference(
            countedCash,
            expectedCash,
            shop.baseCurrency,
            shop.exchangeRate,
          ),
          cashCount,
          countedUsd,
          countedKhr,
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

  /** Record cash put into or taken out of the branch's drawer during the open shift. */
  async addMovement(
    dto: CreateCashMovementDto,
    actor: BranchActor,
  ): Promise<CashMovementView> {
    await this.branchAccess.assertBranch(dto.branchId, accessUser(actor));
    const shopId = await this.shops.currentShopId();
    const [shop, user] = await Promise.all([
      this.prisma.shop.findUniqueOrThrow({
        where: { id: shopId },
        select: { baseCurrency: true },
      }),
      this.prisma.user.findUnique({
        where: { id: actor.userId },
        select: { fullName: true, email: true },
      }),
    ]);
    const row = await this.prisma.cashMovement.create({
      data: {
        branchId: dto.branchId,
        kind: dto.kind,
        amount: dto.amount,
        currency: shop.baseCurrency,
        reason: dto.reason,
        createdById: actor.userId,
        createdByName: user?.fullName || user?.email || '',
      },
      select: MOVEMENT_SELECT,
    });
    await this.audit.record({
      actorId: actor.userId,
      branchId: row.branchId,
      action: 'CASH_MOVEMENT_ADDED',
      target: row.id,
      summary: `cash ${row.kind === CashMovementKind.IN ? 'in' : 'out'} ${row.amount} ${row.currency}: ${row.reason}`,
    });
    return row;
  }

  /**
   * Remove a cash in/out typed by mistake. Only while its shift is still open:
   * a closed shift is frozen.
   */
  async removeMovement(id: string, actor: BranchActor): Promise<void> {
    const found = await this.prisma.cashMovement.findUnique({
      where: { id },
      select: MOVEMENT_SELECT,
    });
    if (!found) {
      throw new NotFoundException({
        code: 'CASH_MOVEMENT_NOT_FOUND',
        message: 'This cash in/out does not exist',
      });
    }
    await this.branchAccess.assertBranch(found.branchId, accessUser(actor));
    await this.prisma.$transaction(async (tx) => {
      // Same lock as close(): a close cannot slip in between the check and the delete.
      await tx.$queryRaw`SELECT id FROM branches WHERE id = ${found.branchId} FOR UPDATE`;
      const lastClose = await this.lastCloseOf(tx, found.branchId);
      if (lastClose && found.createdAt < lastClose.closedAt) {
        throw new ConflictException({
          code: 'SHIFT_ALREADY_CLOSED',
          message: 'This shift is closed; its cash in/out can no longer change',
        });
      }
      await tx.cashMovement.delete({ where: { id } });
    });
    await this.audit.record({
      actorId: actor.userId,
      branchId: found.branchId,
      action: 'CASH_MOVEMENT_REMOVED',
      target: found.id,
      summary: `removed cash ${found.kind === CashMovementKind.IN ? 'in' : 'out'} ${found.amount} ${found.currency}: ${found.reason}`,
    });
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

  /** The branch's opening since the last close (the first one, if older data has several). */
  private openStartOf(db: Db, branchId: string, since: Date | null) {
    return db.shiftStart.findFirst({
      where: { branchId, ...(since ? { openedAt: { gt: since } } : {}) },
      orderBy: { openedAt: 'asc' },
      select: START_SELECT,
    });
  }

  /** Cash in/out of a branch between `from` (included) and `to`, as orders are counted. */
  private movementsOf(db: Db, branchId: string, from: Date, to: Date) {
    return db.cashMovement.findMany({
      where: { branchId, createdAt: { gte: from, lt: to } },
      orderBy: { createdAt: 'desc' },
      select: MOVEMENT_SELECT,
    });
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
      select: { method: true, cashUsd: true, cashKhr: true },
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
          currency: true,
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
      paid.map(({ payments, ...o }) => ({
        ...o,
        method: methodOf(payments),
        cashUsd: payments[0]?.cashUsd ?? null,
        cashKhr: payments[0]?.cashKhr ?? null,
      })),
      refunds.map((r) => ({
        amount: r.amount,
        method: methodOf(r.order.payments),
      })),
      unpaid,
    );
  }
}
