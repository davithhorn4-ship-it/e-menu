import { randomBytes } from 'node:crypto';

import { BadRequestException } from '@nestjs/common';

import {
  PayMode,
  PaymentAttemptStatus,
  PaymentStatus,
  Prisma,
} from '@prisma/client';

// Small payment rules shared by PaymentsService and TableBillsService
// (kept apart so the two services do not import each other's files).

/** Minutes a KHQR stays valid before a new payment must be started. */
export const PAYMENT_TTL_MINUTES = 10;

export const PAID_STATUSES: PaymentStatus[] = [
  PaymentStatus.PAID,
  PaymentStatus.PART_REFUNDED,
  PaymentStatus.REFUNDED,
];

/** A pay-later order whose money staff still have to take. */
export const awaitingMoney = (o: {
  payMode: PayMode;
  paymentStatus: PaymentStatus;
}) =>
  o.paymentStatus === PaymentStatus.UNPAID ||
  (o.payMode === PayMode.LATER &&
    (
      [
        PaymentStatus.PENDING,
        PaymentStatus.FAILED,
        PaymentStatus.EXPIRED,
      ] as PaymentStatus[]
    ).includes(o.paymentStatus));

/** A merchant reference: prefix + time + random, unique per attempt (max 25 chars for KHQR). */
export const newReference = (prefix: 'ORD' | 'CASH' | 'KHQR' | 'BILL') =>
  `${prefix}${Date.now().toString(36).toUpperCase()}${randomBytes(3).toString('hex').toUpperCase()}`;

/** Table bills still waiting that include any of these orders: cancelled (an order was paid another way). */
export const cancelPendingBillsFor = (
  tx: Prisma.TransactionClient,
  orderIds: string[],
) =>
  tx.tableBill.updateMany({
    where: {
      status: PaymentAttemptStatus.PENDING,
      orders: { some: { orderId: { in: orderIds } } },
    },
    data: { status: PaymentAttemptStatus.CANCELLED },
  });

/** Cash that stayed in the drawer, per currency: USD cents and riel. */
export type CashSplit = { cashUsd: number; cashKhr: number };

type Money = 'USD' | 'KHR';

/** A split's worth in `base` minor units, at `rate` riel per dollar. */
export const cashSplitValue = (split: CashSplit, base: Money, rate: number) =>
  base === 'USD'
    ? split.cashUsd + Math.round((split.cashKhr * 100) / rate)
    : split.cashKhr + Math.round((split.cashUsd * rate) / 100);

/** How far a split may miss the bill: the smallest riel note (100 ៛), as riel are rounded to it. */
const tolerance = (base: Money, rate: number) =>
  base === 'USD' ? Math.ceil((100 * 100) / rate) : 100;

/**
 * The dollars and riel staff say stayed in the drawer, checked against the bill.
 * Nothing sent: null (the payment counts all in the order currency).
 */
export function checkCashSplit(
  total: number,
  input: { cashUsd?: number; cashKhr?: number },
  base: Money,
  rate: number,
): CashSplit | null {
  if (input.cashUsd === undefined && input.cashKhr === undefined) return null;
  const split = { cashUsd: input.cashUsd ?? 0, cashKhr: input.cashKhr ?? 0 };
  if (
    Math.abs(cashSplitValue(split, base, rate) - total) > tolerance(base, rate)
  ) {
    throw new BadRequestException({
      code: 'CASH_SPLIT_MISMATCH',
      message: 'The dollars and riel do not add up to the amount due.',
    });
  }
  return split;
}

/**
 * One split for several orders paid together, shared out so each order gets its own and the parts
 * add up exactly to the whole: the base currency first, the other currency for the rest, and the
 * last order takes what is left of both.
 */
export function allocateCashSplit(
  totals: number[],
  split: CashSplit,
  base: Money,
  rate: number,
): CashSplit[] {
  let usd = split.cashUsd;
  let khr = split.cashKhr;
  return totals.map((total, i) => {
    if (i === totals.length - 1) return { cashUsd: usd, cashKhr: khr };
    let part: CashSplit;
    if (base === 'USD') {
      const take = Math.min(Math.max(usd, 0), total);
      part = {
        cashUsd: take,
        cashKhr: Math.round(((total - take) * rate) / 100),
      };
    } else {
      const take = Math.min(Math.max(khr, 0), total);
      part = {
        cashUsd: Math.round(((total - take) * 100) / rate),
        cashKhr: take,
      };
    }
    usd -= part.cashUsd;
    khr -= part.cashKhr;
    return part;
  });
}
