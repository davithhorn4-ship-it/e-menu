import { PaymentMethod } from '@prisma/client';

// What money came in during a shift. Same definitions as the frontend's
// summarizeShift (helpers/utils/metrics.ts):
// - an order belongs to the shift in which it was PAID, not created;
// - refunds count in the shift in which they were given;
// - net = gross − refunds; collected = cash + KHQR − refunds.

/** A paid order in the shift, with how it was paid. */
export type PaidOrder = {
  id: string;
  subtotal: number;
  tax: number;
  service: number;
  total: number;
  method: PaymentMethod;
};

/** A refund given during the shift, and how its order had been paid. */
export type ShiftRefund = { amount: number; method: PaymentMethod };

/** A pay-later order still waiting for its money at the end of the shift. */
export type UnpaidOrder = { total: number };

export type ShiftSummary = {
  orderIds: string[];
  paidOrders: number;
  gross: number;
  tax: number;
  service: number;
  cashSales: number;
  khqrSales: number;
  refunds: number;
  cashRefunds: number;
  net: number;
  collected: number;
  unpaidOrders: number;
  unpaidTotal: number;
};

const sum = <T>(rows: T[], value: (row: T) => number) =>
  rows.reduce((total, row) => total + value(row), 0);

export function summarizeShift(
  paid: PaidOrder[],
  refunds: ShiftRefund[],
  unpaid: UnpaidOrder[],
): ShiftSummary {
  const isCash = (row: { method: PaymentMethod }) =>
    row.method === PaymentMethod.CASH;
  const gross = sum(paid, (o) => o.subtotal);
  const cashSales = sum(paid.filter(isCash), (o) => o.total);
  const khqrSales = sum(
    paid.filter((o) => !isCash(o)),
    (o) => o.total,
  );
  const refunded = sum(refunds, (r) => r.amount);
  return {
    orderIds: paid.map((o) => o.id),
    paidOrders: paid.length,
    gross,
    tax: sum(paid, (o) => o.tax),
    service: sum(paid, (o) => o.service),
    cashSales,
    khqrSales,
    refunds: refunded,
    cashRefunds: sum(refunds.filter(isCash), (r) => r.amount),
    net: gross - refunded,
    collected: cashSales + khqrSales - refunded,
    unpaidOrders: unpaid.length,
    unpaidTotal: sum(unpaid, (o) => o.total),
  };
}
