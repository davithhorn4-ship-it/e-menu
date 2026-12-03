import { createHash, randomBytes } from 'node:crypto';

import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  KitchenStatus,
  OrderEventType,
  OrderSource,
  PayMode,
  PaymentStatus,
  Prisma,
  QrKind,
  ServiceType,
} from '@prisma/client';

import { LiveEvents } from 'src/common/live/live-events';
import { AuditService } from 'src/modules/audit/audit.service';
import {
  accessUser,
  BranchAccessService,
  type BranchActor,
} from 'src/modules/branches/branch-access.service';
import type { MenuSnapshot } from 'src/modules/menu/versions/menu-versions.service';
import { ShopContextService } from 'src/modules/shops/shop-context.service';
import { TablesService } from 'src/modules/tables/tables.service';
import { PrismaService } from 'src/prisma/prisma.service';
import { PublicCheckoutDto, StaffCheckoutDto } from './dto/checkout.dto';
import {
  ORDER_SELECT,
  toGuestView,
  toOrderView,
  type OrderView,
} from './order-view';
import { PaymentsService } from './payments.service';
import {
  type BranchOverride,
  type CartLine,
  type CheckoutIssue,
  computeTotals,
  priceLines,
} from './pricing';

type Tx = Prisma.TransactionClient;

/** The tracking-link token a guest keeps; only its hash is stored. */
const newViewToken = () => randomBytes(21).toString('base64url');
export const hashViewToken = (token: string) =>
  createHash('sha256').update(token, 'utf8').digest('hex');

const checkoutRefused = (issues: CheckoutIssue[]) =>
  new UnprocessableEntityException({
    code: 'CHECKOUT_INVALID',
    message: 'Some items cannot be ordered. Check the cart and try again.',
    issues,
  });

/** Everything about a new order except its lines and prices. */
type PlaceInput = {
  branchId: string;
  tableId: string | null;
  tableName: string;
  source: OrderSource;
  serviceType: ServiceType;
  payMode: PayMode;
  customerName: string;
  note: string;
  /** null = use the shop's percentage. */
  branchTaxPercent: number | null;
  branchServicePercent: number | null;
  /** Staff who took it; null = the guest. */
  actorId: string | null;
};

/**
 * Places orders. Prices always come from the published menu and the live
 * branch settings, never from the browser. Pay now: the order waits for its
 * KHQR and reaches the kitchen once paid. Pay later (and every staff order):
 * the kitchen gets it at once and staff collect the money afterwards.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shops: ShopContextService,
    private readonly tables: TablesService,
    private readonly branchAccess: BranchAccessService,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
    private readonly live: LiveEvents,
  ) {}

  /** The guest app's checkout. Returns the order and the guest's tracking token (shown once). */
  async guestCheckout(
    dto: PublicCheckoutDto,
  ): Promise<{ order: OrderView; viewToken: string }> {
    const { table, branch } = await this.tables.resolveToken(dto.token);
    const viewToken = newViewToken();
    const id = await this.place(
      {
        branchId: table.branchId,
        tableId: table.id,
        tableName: table.name,
        source: OrderSource.GUEST,
        // A counter QR is always takeaway.
        serviceType:
          table.kind === QrKind.BRANCH ? ServiceType.TAKEAWAY : dto.serviceType,
        payMode: dto.payMode ?? PayMode.NOW,
        customerName: dto.customerName ?? '',
        note: dto.note ?? '',
        branchTaxPercent: branch.taxPercent,
        branchServicePercent: branch.servicePercent,
        actorId: null,
      },
      dto.lines,
      hashViewToken(viewToken),
    );
    const row = await this.prisma.order.findUniqueOrThrow({
      where: { id },
      select: ORDER_SELECT,
    });
    return { order: toGuestView(row), viewToken };
  }

  /** Staff point of sale: goes to the kitchen at once, unpaid. Audited. */
  async staffCheckout(
    dto: StaffCheckoutDto,
    actor: BranchActor,
  ): Promise<OrderView> {
    await this.branchAccess.assertBranch(dto.branchId, accessUser(actor));
    const branch = await this.prisma.branch.findUniqueOrThrow({
      where: { id: dto.branchId },
      select: { isActive: true, taxPercent: true, servicePercent: true },
    });
    if (!branch.isActive) {
      throw new ConflictException({
        code: 'BRANCH_CLOSED',
        message: 'This branch is switched off.',
      });
    }
    // No table = the branch's counter QR row when it has one.
    const table = await this.prisma.diningTable.findFirst({
      where: {
        branchId: dto.branchId,
        deletedAt: null,
        isActive: true,
        ...(dto.tableId ? { id: dto.tableId } : { kind: QrKind.BRANCH }),
      },
      select: { id: true, name: true, kind: true },
    });
    if (dto.tableId && !table) {
      throw new NotFoundException({
        code: 'TABLE_NOT_FOUND',
        message: 'Table not found',
      });
    }
    const atTable = table?.kind === QrKind.TABLE;
    const id = await this.place(
      {
        branchId: dto.branchId,
        tableId: table?.id ?? null,
        tableName: table?.name ?? 'Counter',
        source: OrderSource.STAFF,
        serviceType: atTable ? dto.serviceType : ServiceType.TAKEAWAY,
        payMode: PayMode.LATER,
        customerName: dto.customerName ?? '',
        note: '',
        branchTaxPercent:
          branch.taxPercent === null ? null : branch.taxPercent.toNumber(),
        branchServicePercent:
          branch.servicePercent === null
            ? null
            : branch.servicePercent.toNumber(),
        actorId: actor.userId,
      },
      dto.lines,
      hashViewToken(newViewToken()),
    );
    const row = await this.prisma.order.findUniqueOrThrow({
      where: { id },
      select: ORDER_SELECT,
    });
    await this.audit.record({
      actorId: actor.userId,
      branchId: dto.branchId,
      action: 'STAFF_ORDER',
      target: row.orderNo,
      summary: `${row.tableName} · ${row.total} ${row.currency} minor units`,
    });
    return toOrderView(row);
  }

  /** Prices the cart and writes the order in one transaction. Returns its id. */
  private async place(
    order: PlaceInput,
    lines: CartLine[],
    viewTokenHash: string,
  ): Promise<string> {
    const shopId = await this.shops.currentShopId();
    const [shop, version, overrides] = await Promise.all([
      this.prisma.shop.findUniqueOrThrow({
        where: { id: shopId },
        select: {
          baseCurrency: true,
          taxPercent: true,
          servicePercent: true,
          pricesIncludeTax: true,
        },
      }),
      this.prisma.menuVersion.findFirst({
        where: { shopId },
        orderBy: { version: 'desc' },
        select: { id: true, snapshot: true },
      }),
      this.overridesOf(order.branchId),
    ]);
    if (!version) {
      throw new ConflictException({
        code: 'MENU_NOT_PUBLISHED',
        message: 'The menu is not published yet.',
      });
    }
    const priced = priceLines(
      version.snapshot as unknown as MenuSnapshot,
      overrides,
      lines,
    );
    if (!priced.ok) throw checkoutRefused(priced.issues);

    const taxPercent = order.branchTaxPercent ?? shop.taxPercent.toNumber();
    const servicePercent =
      order.branchServicePercent ?? shop.servicePercent.toNumber();
    const subtotal = priced.items.reduce(
      (sum, item) => sum + item.lineTotal,
      0,
    );
    const totals = computeTotals(
      subtotal,
      taxPercent,
      servicePercent,
      shop.pricesIncludeTax,
    );
    const payLater = order.payMode === PayMode.LATER;

    const id = await this.prisma.$transaction(async (tx) => {
      const orderNo = await this.nextOrderNo(tx, order.branchId);
      const created = await tx.order.create({
        data: {
          shopId,
          branchId: order.branchId,
          tableId: order.tableId,
          menuVersionId: version.id,
          orderNo,
          viewTokenHash,
          source: order.source,
          serviceType: order.serviceType,
          payMode: order.payMode,
          tableName: order.tableName,
          customerName: order.customerName,
          note: order.note,
          ...totals,
          currency: shop.baseCurrency,
          // Pay now: KHQR first, kitchen after payment. Pay later: kitchen now.
          paymentStatus: payLater
            ? PaymentStatus.UNPAID
            : PaymentStatus.PENDING,
          kitchenStatus: payLater
            ? KitchenStatus.RECEIVED
            : KitchenStatus.NOT_RELEASED,
          items: {
            create: priced.items.map((item, index) => ({
              productId: item.productId,
              variantId: item.variantId,
              name: item.name,
              nameKm: item.nameKm,
              variantName: item.variantName,
              variantNameKm: item.variantNameKm,
              unitPrice: item.unitPrice,
              quantity: item.quantity,
              lineTotal: item.lineTotal,
              note: item.note,
              sortOrder: index,
              options: { create: item.options },
            })),
          },
          events: {
            create: [
              {
                type: OrderEventType.CREATED,
                actorId: order.actorId,
                note: order.source === OrderSource.STAFF ? 'staff' : '',
              },
              ...(payLater
                ? [
                    { type: OrderEventType.PAY_LATER },
                    { type: OrderEventType.RECEIVED },
                  ]
                : [{ type: OrderEventType.PAYMENT_PENDING }]),
            ],
          },
        },
        select: { id: true, total: true, currency: true, tableName: true },
      });
      if (!payLater) await this.payments.newKhqrAttempt(tx, created);
      return created.id;
    });
    // A new order: the live boards of the branch reload.
    this.live.emit('orders', order.branchId);
    return id;
  }

  /** Live per-branch settings: sold out, hidden, branch price. */
  private async overridesOf(
    branchId: string,
  ): Promise<Map<string, BranchOverride>> {
    const rows = await this.prisma.branchProductOverride.findMany({
      where: { branchId },
      select: { productId: true, price: true, soldOut: true, hidden: true },
    });
    return new Map(rows.map(({ productId, ...o }) => [productId, o]));
  }

  /** "A-0042": the branch prefix and the next number (locks the branch row, so no two orders share it). */
  private async nextOrderNo(tx: Tx, branchId: string): Promise<string> {
    const branch = await tx.branch.update({
      where: { id: branchId },
      data: { orderSeq: { increment: 1 } },
      select: { orderSeq: true, orderPrefix: true },
    });
    return `${branch.orderPrefix}-${String(branch.orderSeq).padStart(4, '0')}`;
  }
}
