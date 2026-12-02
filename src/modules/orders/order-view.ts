import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** What every order endpoint selects: the order, its items, latest payment and timeline. */
export const ORDER_SELECT = {
  id: true,
  branchId: true,
  tableId: true,
  orderNo: true,
  source: true,
  serviceType: true,
  payMode: true,
  tableName: true,
  customerName: true,
  note: true,
  subtotal: true,
  service: true,
  tax: true,
  total: true,
  refundedAmount: true,
  currency: true,
  paymentStatus: true,
  kitchenStatus: true,
  paidAt: true,
  kitchenPrintedAt: true,
  printCount: true,
  clearedAt: true,
  createdAt: true,
  updatedAt: true,
  menuVersion: { select: { version: true } },
  items: {
    orderBy: { sortOrder: 'asc' },
    select: {
      productId: true,
      variantId: true,
      name: true,
      nameKm: true,
      variantName: true,
      variantNameKm: true,
      unitPrice: true,
      quantity: true,
      lineTotal: true,
      note: true,
      options: { select: { name: true, nameKm: true, priceDelta: true } },
    },
  },
  // Only the latest payment attempt: that is how the order was (or will be) paid.
  payments: {
    orderBy: { attempt: 'desc' },
    take: 1,
    select: {
      reference: true,
      attempt: true,
      method: true,
      status: true,
      amount: true,
      currency: true,
      khqr: true,
      khqrMd5: true,
      expiresAt: true,
      paidAt: true,
    },
  },
  events: {
    orderBy: { at: 'asc' },
    select: {
      type: true,
      amount: true,
      note: true,
      at: true,
      actor: { select: { fullName: true } },
    },
  },
} satisfies Prisma.OrderSelect;

export type OrderRow = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;

/** An order as the dashboard reads it. Ids of staff are never sent, only names. */
export type OrderView = Omit<
  OrderRow,
  'menuVersion' | 'payments' | 'events'
> & {
  menuVersion: number | null;
  payment: OrderRow['payments'][number] | null;
  events: {
    type: OrderRow['events'][number]['type'];
    amount: number | null;
    note: string;
    at: Date;
    /** Staff name; null = the guest or the system. */
    by: string | null;
  }[];
};

export const toOrderView = ({
  menuVersion,
  payments,
  events,
  ...order
}: OrderRow): OrderView => ({
  ...order,
  menuVersion: menuVersion?.version ?? null,
  payment: payments[0] ?? null,
  events: events.map(({ actor, ...event }) => ({
    ...event,
    by: actor?.fullName ?? null,
  })),
});

/** What the guest's phone sees: the same order without staff names. */
export const toGuestView = (row: OrderRow): OrderView => {
  const view = toOrderView(row);
  return { ...view, events: view.events.map((e) => ({ ...e, by: null })) };
};

export const orderNotFound = () =>
  new NotFoundException({
    code: 'ORDER_NOT_FOUND',
    message: 'Order not found',
  });
