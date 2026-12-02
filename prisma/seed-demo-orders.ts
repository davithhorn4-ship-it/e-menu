import { createHash, randomBytes } from 'node:crypto';

import {
  CallReason,
  CallStatus,
  KitchenStatus,
  OrderEventType,
  PayMode,
  PaymentAttemptStatus,
  PaymentMethod,
  PaymentStatus,
  PrismaClient,
  QrKind,
  ServiceType,
  TicketLanguage,
} from '@prisma/client';

import {
  cashCountInBase,
  cleanCashCount,
  noteTotal,
} from '../src/modules/shifts/cash-count';
import { summarizeShift } from '../src/modules/shifts/shift-summary';

/**
 * Demo history for the reports, dashboard, shift closes, staff calls and
 * printer settings: four weeks of orders in both branches, in every stage.
 * Each part is added only when that branch has none yet, so running the seed
 * again changes nothing. Numbers come from a fixed random seed, so every
 * fresh install gets the same-looking data (dates move with today).
 */

const DAYS = 28;
/** Daily shift closes for the last few days (Main Branch only). */
const CLOSE_DAYS = 7;
const CLOSE_HOUR = 21;

// ---- Small deterministic random helper (same data on every fresh install)

function makeRandom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return state / 2 ** 32;
  };
  return {
    next,
    int: (min: number, max: number) =>
      min + Math.floor(next() * (max - min + 1)),
    pick: <T>(list: T[]): T => list[Math.floor(next() * list.length)],
    chance: (p: number) => next() < p,
  };
}

const minutes = (n: number) => n * 60_000;
const atTime = (day: Date, hour: number, minute: number) => {
  const d = new Date(day);
  d.setHours(hour, minute, 0, 0);
  return d;
};
const daysAgo = (n: number) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d;
};

type MenuLine = {
  productId: string;
  name: string;
  nameKm: string;
  basePrice: number;
  variants: { id: string; name: string; nameKm: string; price: number }[];
  /** First option of each required group (what most guests pick). */
  requiredOptions: {
    id: string;
    name: string;
    nameKm: string;
    priceDelta: number;
  }[];
};

async function loadMenu(
  prisma: PrismaClient,
  shopId: string,
): Promise<MenuLine[]> {
  const products = await prisma.product.findMany({
    where: { shopId, isActive: true, deletedAt: null },
    select: {
      id: true,
      name: true,
      nameKm: true,
      basePrice: true,
      variants: {
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, name: true, nameKm: true, price: true },
      },
      modifierGroups: {
        orderBy: { sortOrder: 'asc' },
        select: {
          group: {
            select: {
              required: true,
              options: {
                where: { isActive: true },
                orderBy: { sortOrder: 'asc' },
                take: 1,
                select: {
                  id: true,
                  name: true,
                  nameKm: true,
                  priceDelta: true,
                },
              },
            },
          },
        },
      },
    },
  });
  return products.map((p) => ({
    productId: p.id,
    name: p.name,
    nameKm: p.nameKm,
    basePrice: p.basePrice,
    variants: p.variants,
    requiredOptions: p.modifierGroups
      .filter((g) => g.group.required)
      .flatMap((g) => g.group.options),
  }));
}

type Stage =
  | 'PENDING'
  | 'FAILED'
  | 'UNPAID'
  | 'PAID_OPEN'
  | 'CLEARED'
  | 'REFUNDED_PART'
  | 'REFUNDED_FULL';

/** What happens to an order, by age: older orders are finished, today's are still in progress. */
function pickStage(
  random: ReturnType<typeof makeRandom>,
  day: number,
  createdAt: Date,
): Stage {
  const ageMinutes = (Date.now() - createdAt.getTime()) / 60_000;
  if (day === 0 && ageMinutes < 180) {
    return random.pick<Stage>([
      'PENDING',
      'UNPAID',
      'UNPAID',
      'PAID_OPEN',
      'PAID_OPEN',
      'CLEARED',
    ]);
  }
  const roll = random.next();
  if (roll < 0.03) return 'FAILED';
  if (roll < 0.05) return 'REFUNDED_PART';
  if (roll < 0.06) return 'REFUNDED_FULL';
  return 'CLEARED';
}

async function seedBranchOrders(
  prisma: PrismaClient,
  shop: { id: string; servicePercent: number; taxPercent: number },
  branch: {
    id: string;
    name: string;
    orderPrefix: string;
    servicePercent: number | null;
    busy: number;
  },
  menu: MenuLine[],
  staffId: string | null,
  menuVersionId: string | null,
  random: ReturnType<typeof makeRandom>,
) {
  const tables = await prisma.diningTable.findMany({
    where: { branchId: branch.id, deletedAt: null, isActive: true },
    select: { id: true, name: true, kind: true },
  });
  const dineIn = tables.filter((t) => t.kind === QrKind.TABLE);
  const counter = tables.find((t) => t.kind === QrKind.BRANCH) ?? null;
  const servicePercent = branch.servicePercent ?? shop.servicePercent;

  // Every order of every day first, so numbers go up with time.
  const planned: Date[] = [];
  for (let day = DAYS - 1; day >= 0; day--) {
    const weekend = [0, 6].includes(daysAgo(day).getDay());
    const count = random.int(branch.busy, branch.busy + 6) + (weekend ? 4 : 0);
    for (let i = 0; i < count; i++) {
      const at = atTime(daysAgo(day), random.int(7, 20), random.int(0, 59));
      if (at.getTime() < Date.now() - minutes(5)) planned.push(at);
    }
  }
  planned.sort((a, b) => a.getTime() - b.getTime());

  let seq = 0;
  for (const createdAt of planned) {
    seq++;
    const day = Math.round(
      (daysAgo(0).getTime() - atTime(createdAt, 0, 0).getTime()) / 86_400_000,
    );
    const stage = pickStage(random, day, createdAt);
    const takeaway = !dineIn.length || random.chance(0.15);
    const table = takeaway ? counter : random.pick(dineIn);

    // Lines: 1–4 dishes, each with a size and the usual options.
    const lines = Array.from({ length: random.int(1, 4) }, (_, index) => {
      const product = random.pick(menu);
      const variant = product.variants.length
        ? random.pick(product.variants)
        : null;
      const options = product.requiredOptions;
      const unitPrice =
        (variant?.price ?? product.basePrice) +
        options.reduce((s, o) => s + o.priceDelta, 0);
      const quantity = random.chance(0.8) ? 1 : 2;
      return {
        product,
        variant,
        options,
        unitPrice,
        quantity,
        lineTotal: unitPrice * quantity,
        index,
      };
    });
    const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
    const service = Math.round((subtotal * servicePercent) / 100);
    const tax = Math.round(((subtotal + service) * shop.taxPercent) / 100);
    const total = subtotal + service + tax;

    // Cash orders are paid at the counter (pay later); KHQR mostly from the phone (pay now).
    const method =
      stage === 'PENDING' || stage === 'FAILED'
        ? PaymentMethod.KHQR
        : random.chance(0.4)
          ? PaymentMethod.CASH
          : PaymentMethod.KHQR;
    const payMode =
      stage === 'UNPAID' || method === PaymentMethod.CASH
        ? PayMode.LATER
        : PayMode.NOW;
    const paid = [
      'PAID_OPEN',
      'CLEARED',
      'REFUNDED_PART',
      'REFUNDED_FULL',
    ].includes(stage);
    const paidAt = paid
      ? new Date(
          createdAt.getTime() +
            minutes(
              payMode === PayMode.NOW ? random.int(1, 3) : random.int(25, 70),
            ),
        )
      : null;
    const clearedAt =
      ['CLEARED', 'REFUNDED_PART', 'REFUNDED_FULL'].includes(stage) && paidAt
        ? new Date(
            Math.min(
              paidAt.getTime() + minutes(random.int(10, 40)),
              Date.now() - minutes(1),
            ),
          )
        : null;
    const refundAmount =
      stage === 'REFUNDED_FULL'
        ? total
        : stage === 'REFUNDED_PART'
          ? Math.min(total, lines[0].unitPrice)
          : 0;
    const refundAt =
      refundAmount && clearedAt
        ? new Date(clearedAt.getTime() - minutes(2))
        : null;

    const paymentStatus: PaymentStatus = {
      PENDING: PaymentStatus.PENDING,
      FAILED: random.chance(0.5) ? PaymentStatus.FAILED : PaymentStatus.EXPIRED,
      UNPAID: PaymentStatus.UNPAID,
      PAID_OPEN: PaymentStatus.PAID,
      CLEARED: PaymentStatus.PAID,
      REFUNDED_PART:
        refundAmount === total
          ? PaymentStatus.REFUNDED
          : PaymentStatus.PART_REFUNDED,
      REFUNDED_FULL: PaymentStatus.REFUNDED,
    }[stage];
    const kitchenStatus: KitchenStatus =
      stage === 'PENDING' || stage === 'FAILED'
        ? KitchenStatus.NOT_RELEASED
        : clearedAt
          ? KitchenStatus.SERVED
          : KitchenStatus.RECEIVED;
    const attemptStatus: PaymentAttemptStatus = paid
      ? PaymentAttemptStatus.PAID
      : paymentStatus === PaymentStatus.FAILED
        ? PaymentAttemptStatus.FAILED
        : paymentStatus === PaymentStatus.EXPIRED
          ? PaymentAttemptStatus.EXPIRED
          : PaymentAttemptStatus.PENDING;

    // Pay now: the ticket prints a second after the payment arrives.
    const kitchenAt =
      payMode === PayMode.LATER
        ? createdAt
        : paidAt && new Date(paidAt.getTime() + 1000);
    const events: {
      type: OrderEventType;
      at: Date;
      actorId?: string | null;
      amount?: number;
    }[] = [
      { type: OrderEventType.CREATED, at: createdAt },
      {
        type:
          payMode === PayMode.LATER
            ? OrderEventType.PAY_LATER
            : OrderEventType.PAYMENT_PENDING,
        at: createdAt,
      },
    ];
    if (paymentStatus === PaymentStatus.FAILED)
      events.push({
        type: OrderEventType.PAYMENT_FAILED,
        at: new Date(createdAt.getTime() + minutes(2)),
      });
    if (paymentStatus === PaymentStatus.EXPIRED)
      events.push({
        type: OrderEventType.PAYMENT_EXPIRED,
        at: new Date(createdAt.getTime() + minutes(10)),
      });
    // Pay now: paid first, then the kitchen gets it. Pay later: the kitchen first.
    const paidEvent = paidAt
      ? [
          {
            type: OrderEventType.PAID,
            at: paidAt,
            actorId: method === PaymentMethod.CASH ? staffId : null,
            amount: total,
          },
        ]
      : [];
    const kitchenEvents =
      kitchenAt && kitchenStatus !== KitchenStatus.NOT_RELEASED
        ? [
            { type: OrderEventType.RECEIVED, at: kitchenAt },
            { type: OrderEventType.TICKET_PRINTED, at: kitchenAt },
          ]
        : [];
    events.push(
      ...(payMode === PayMode.NOW
        ? [...paidEvent, ...kitchenEvents]
        : [...kitchenEvents, ...paidEvent]),
    );
    if (refundAt)
      events.push({
        type: OrderEventType.REFUNDED,
        at: refundAt,
        actorId: staffId,
        amount: refundAmount,
      });
    if (clearedAt)
      events.push({
        type: OrderEventType.CLEARED,
        at: clearedAt,
        actorId: staffId,
      });

    const orderNo = `${branch.orderPrefix}-${String(seq).padStart(4, '0')}`;
    const order = await prisma.order.create({
      data: {
        shopId: shop.id,
        branchId: branch.id,
        tableId: table?.id ?? null,
        menuVersionId,
        orderNo,
        viewTokenHash: createHash('sha256')
          .update(randomBytes(16))
          .digest('hex'),
        serviceType: takeaway ? ServiceType.TAKEAWAY : ServiceType.DINE_IN,
        payMode,
        tableName: table?.name ?? 'Counter',
        subtotal,
        service,
        tax,
        total,
        refundedAmount: refundAmount,
        paymentStatus,
        kitchenStatus,
        paidAt,
        kitchenPrintedAt:
          kitchenAt && kitchenStatus !== KitchenStatus.NOT_RELEASED
            ? kitchenAt
            : null,
        printCount:
          kitchenAt && kitchenStatus !== KitchenStatus.NOT_RELEASED ? 1 : 0,
        clearedAt,
        createdAt,
        items: {
          create: lines.map((l) => ({
            productId: l.product.productId,
            variantId: l.variant?.id ?? null,
            name: l.product.name,
            nameKm: l.product.nameKm,
            variantName: l.variant?.name ?? '',
            variantNameKm: l.variant?.nameKm ?? '',
            unitPrice: l.unitPrice,
            quantity: l.quantity,
            lineTotal: l.lineTotal,
            sortOrder: l.index,
            options: {
              create: l.options.map((o) => ({
                optionId: o.id,
                name: o.name,
                nameKm: o.nameKm,
                priceDelta: o.priceDelta,
              })),
            },
          })),
        },
        events: {
          create: events.map((e) => ({
            type: e.type,
            at: e.at,
            actorId: e.actorId ?? null,
            amount: e.amount ?? null,
          })),
        },
        payments: {
          create: {
            attempt: 1,
            reference: `DEMO-${branch.orderPrefix}-${String(seq).padStart(5, '0')}-${randomBytes(3).toString('hex')}`,
            method,
            status: attemptStatus,
            amount: total,
            expiresAt:
              method === PaymentMethod.KHQR
                ? new Date(createdAt.getTime() + minutes(10))
                : null,
            paidAt,
            collectedById:
              method === PaymentMethod.CASH && paidAt ? staffId : null,
            createdAt,
          },
        },
      },
      select: { id: true },
    });
    if (refundAmount && refundAt) {
      await prisma.refund.create({
        data: {
          orderId: order.id,
          amount: refundAmount,
          reason: refundAmount === total ? 'Wrong order' : 'Item not available',
          createdById: staffId,
          createdAt: refundAt,
        },
      });
    }
  }

  await prisma.branch.update({
    where: { id: branch.id },
    data: { orderSeq: seq },
  });
  console.log(`${branch.name}: ${seq} orders over ${DAYS} days.`);
}

/** Daily Z reports for the last few days, counted with the API's own rules. */
async function seedShiftCloses(
  prisma: PrismaClient,
  shop: { id: string; baseCurrency: 'USD' | 'KHR'; exchangeRate: number },
  branch: { id: string; name: string; orderPrefix: string },
  closer: { id: string; fullName: string } | null,
  random: ReturnType<typeof makeRandom>,
) {
  if (await prisma.shiftClose.count({ where: { branchId: branch.id } })) {
    console.log(`${branch.name} already has shift closes; left unchanged.`);
    return;
  }
  let seq = 0;
  for (let day = CLOSE_DAYS; day >= 1; day--) {
    const openedAt =
      seq === 0 ? daysAgo(day) : atTime(daysAgo(day + 1), CLOSE_HOUR, 30);
    const closedAt = atTime(daysAgo(day), CLOSE_HOUR, 30);
    const paidWhere = {
      branchId: branch.id,
      paidAt: { gte: openedAt, lt: closedAt },
      paymentStatus: {
        in: [
          PaymentStatus.PAID,
          PaymentStatus.PART_REFUNDED,
          PaymentStatus.REFUNDED,
        ],
      },
    };
    const paidPayment = {
      where: { status: PaymentAttemptStatus.PAID },
      take: 1,
      select: { method: true },
    };
    const [paid, refunds, unpaid] = await Promise.all([
      prisma.order.findMany({
        where: paidWhere,
        select: {
          id: true,
          subtotal: true,
          tax: true,
          service: true,
          total: true,
          payments: paidPayment,
        },
      }),
      prisma.refund.findMany({
        where: {
          order: { branchId: branch.id },
          createdAt: { gte: openedAt, lt: closedAt },
        },
        select: { amount: true, order: { select: { payments: paidPayment } } },
      }),
      // Same rule as ShiftsService: pay-later orders not paid and not cleared yet.
      prisma.order.findMany({
        where: {
          branchId: branch.id,
          payMode: PayMode.LATER,
          paymentStatus: {
            notIn: [
              PaymentStatus.PAID,
              PaymentStatus.PART_REFUNDED,
              PaymentStatus.REFUNDED,
            ],
          },
          kitchenStatus: {
            notIn: [KitchenStatus.SERVED, KitchenStatus.CANCELLED],
          },
          createdAt: { lt: closedAt },
        },
        select: { total: true },
      }),
    ]);
    const methodOf = (p: { method: PaymentMethod }[]) =>
      p[0]?.method ?? PaymentMethod.KHQR;
    const summary = summarizeShift(
      paid.map(({ payments, ...o }) => ({ ...o, method: methodOf(payments) })),
      refunds.map((r) => ({
        amount: r.amount,
        method: methodOf(r.order.payments),
      })),
      unpaid,
    );

    // Staff count the drawer: usually right, sometimes a dollar off.
    const openingCash = 2000;
    const expectedCash = openingCash + summary.cashSales - summary.cashRefunds;
    const counted = expectedCash + random.pick([0, 0, 0, 0, -100, 100]);
    const dollars = Math.floor(counted / 100);
    const cashCount = cleanCashCount({
      USD: { '20': Math.floor(dollars / 20), '1': dollars % 20 },
      KHR: {
        '100': Math.round((((counted % 100) / 100) * shop.exchangeRate) / 100),
      },
    });
    const countedCash = cashCountInBase(
      cashCount,
      shop.baseCurrency,
      shop.exchangeRate,
    );
    const bankExpected =
      summary.khqrSales - (summary.refunds - summary.cashRefunds);
    seq++;
    const { orderIds, ...totals } = summary;
    const close = await prisma.shiftClose.create({
      data: {
        ...totals,
        branchId: branch.id,
        closeNo: `Z-${branch.orderPrefix}-${String(seq).padStart(4, '0')}`,
        openedAt,
        closedAt,
        closedById: closer?.id ?? null,
        closedByName: closer?.fullName ?? '',
        currency: shop.baseCurrency,
        openingCash,
        expectedCash,
        countedCash,
        difference: countedCash - expectedCash,
        cashCount,
        countedUsd: noteTotal(cashCount.USD, 'USD'),
        countedKhr: noteTotal(cashCount.KHR, 'KHR'),
        exchangeRate: shop.exchangeRate,
        bankExpected,
        bankReported: bankExpected,
        bankDifference: 0,
        orders: { connect: orderIds.map((id) => ({ id })) },
      },
      select: { closeNo: true, collected: true, difference: true },
    });
    await prisma.auditLog.create({
      data: {
        shopId: shop.id,
        branchId: branch.id,
        actorId: closer?.id ?? null,
        actorName: closer?.fullName ?? '',
        action: 'SHIFT_CLOSED',
        target: close.closeNo,
        summary: `collected ${close.collected}, cash difference ${close.difference} (${shop.baseCurrency} minor units)`,
        createdAt: closedAt,
      },
    });
  }
  await prisma.branch.update({
    where: { id: branch.id },
    data: { closeSeq: seq },
  });
  console.log(`${branch.name}: ${seq} daily shift closes.`);
}

async function seedServiceCalls(
  prisma: PrismaClient,
  branchId: string,
  branchName: string,
  staffId: string | null,
  random: ReturnType<typeof makeRandom>,
) {
  if (await prisma.serviceCall.count({ where: { branchId } })) {
    console.log(`${branchName} already has staff calls; left unchanged.`);
    return;
  }
  const tables = await prisma.diningTable.findMany({
    where: { branchId, kind: QrKind.TABLE, deletedAt: null },
    select: { id: true, name: true },
  });
  if (!tables.length) return;
  const reasons = [CallReason.HELP, CallReason.BILL, CallReason.WATER];
  // Handled calls from the last days, then two still waiting right now.
  const done = Array.from({ length: 12 }, () => {
    const table = random.pick(tables);
    const createdAt = atTime(
      daysAgo(random.int(1, 6)),
      random.int(8, 20),
      random.int(0, 59),
    );
    return {
      branchId,
      tableId: table.id,
      tableName: table.name,
      reason: random.pick(reasons),
      status: CallStatus.DONE,
      handledById: staffId,
      handledAt: new Date(createdAt.getTime() + minutes(random.int(1, 4))),
      createdAt,
    };
  });
  const open = tables.slice(2, 4).map((table, i) => ({
    branchId,
    tableId: table.id,
    tableName: table.name,
    reason: i === 0 ? CallReason.BILL : CallReason.WATER,
    status: CallStatus.OPEN,
    createdAt: new Date(Date.now() - minutes(2 + i * 3)),
  }));
  await prisma.serviceCall.createMany({ data: [...done, ...open] });
  console.log(
    `${branchName}: ${done.length} handled and ${open.length} open staff calls.`,
  );
}

async function seedPrintSettings(
  prisma: PrismaClient,
  branchIds: Map<string, string>,
) {
  const plan: Record<
    string,
    {
      paperWidth: number;
      autoPrint: boolean;
      copies: number;
      ticketLanguage: TicketLanguage;
    }
  > = {
    'Main Branch': {
      paperWidth: 80,
      autoPrint: true,
      copies: 1,
      ticketLanguage: TicketLanguage.both,
    },
    Riverside: {
      paperWidth: 58,
      autoPrint: false,
      copies: 2,
      ticketLanguage: TicketLanguage.km,
    },
  };
  for (const [name, settings] of Object.entries(plan)) {
    const branchId = branchIds.get(name);
    if (
      !branchId ||
      (await prisma.printSetting.findUnique({ where: { branchId } }))
    )
      continue;
    await prisma.printSetting.create({ data: { branchId, ...settings } });
    console.log(`${name}: printer settings saved.`);
  }
}

/**
 * SEED_DEMO_RESET=true: deletes the order history of the shop (orders and
 * their payments, refunds and timeline, shift closes, staff calls, close
 * audits) so the next run makes fresh history dated from today. Local demo
 * databases only; menu, tables, staff and settings are kept.
 */
export async function resetDemoHistory(prisma: PrismaClient, shopId: string) {
  const branch = { shopId };
  await prisma.$transaction([
    prisma.refund.deleteMany({ where: { order: { branch } } }),
    prisma.order.deleteMany({ where: { branch } }),
    prisma.shiftClose.deleteMany({ where: { branch } }),
    prisma.serviceCall.deleteMany({ where: { branch } }),
    prisma.auditLog.deleteMany({ where: { shopId, action: 'SHIFT_CLOSED' } }),
    prisma.branch.updateMany({
      where: branch,
      data: { orderSeq: 0, closeSeq: 0 },
    }),
  ]);
  console.log('Demo history deleted (orders, shift closes, staff calls).');
}

export async function seedDemoOrders(
  prisma: PrismaClient,
  shopId: string,
  branchIds: Map<string, string>,
) {
  const random = makeRandom(20261120);
  const shop = await prisma.shop.findUniqueOrThrow({
    where: { id: shopId },
    select: {
      id: true,
      baseCurrency: true,
      exchangeRate: true,
      servicePercent: true,
      taxPercent: true,
    },
  });
  const menu = await loadMenu(prisma, shopId);
  const version = await prisma.menuVersion.findFirst({
    where: { shopId },
    orderBy: { version: 'desc' },
    select: { id: true },
  });
  const cashier = await prisma.user.findUnique({
    where: { email: 'cashier@demo.com' },
    select: { id: true, fullName: true },
  });
  const shopNumbers = {
    id: shop.id,
    servicePercent: Number(shop.servicePercent),
    taxPercent: Number(shop.taxPercent),
  };

  const plan = [
    { name: 'Main Branch', busy: 10 },
    { name: 'Riverside', busy: 5 },
  ];
  for (const { name, busy } of plan) {
    const branchId = branchIds.get(name);
    if (!branchId) continue;
    const branch = await prisma.branch.findUniqueOrThrow({
      where: { id: branchId },
      select: { id: true, name: true, orderPrefix: true, servicePercent: true },
    });
    if (!menu.length) {
      console.log('No menu yet; demo orders skipped.');
      break;
    }
    if (await prisma.order.count({ where: { branchId } })) {
      console.log(`${name} already has orders; left unchanged.`);
    } else {
      await seedBranchOrders(
        prisma,
        shopNumbers,
        {
          ...branch,
          servicePercent:
            branch.servicePercent === null
              ? null
              : Number(branch.servicePercent),
          busy,
        },
        menu,
        cashier?.id ?? null,
        version?.id ?? null,
        random,
      );
    }
    if (name === 'Main Branch') {
      await seedShiftCloses(
        prisma,
        {
          id: shop.id,
          baseCurrency: shop.baseCurrency,
          exchangeRate: shop.exchangeRate,
        },
        branch,
        cashier,
        random,
      );
    }
    await seedServiceCalls(prisma, branchId, name, cashier?.id ?? null, random);
  }
  await seedPrintSettings(prisma, branchIds);
}
