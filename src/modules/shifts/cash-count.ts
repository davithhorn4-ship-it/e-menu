import { CashMovementKind, Currency } from '@prisma/client';

// Banknote counting for the cash drawer. A Cambodian drawer holds both
// dollars and riel; the total is converted to the shop's base currency at the
// shop's exchange rate. Same rules as the frontend's shift/core/cash.ts.

/** Face values of the notes in a drawer (USD in dollars, KHR in riel). */
export const DENOMINATIONS: Record<Currency, number[]> = {
  USD: [100, 50, 20, 10, 5, 2, 1],
  KHR: [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 100],
};

/** How many of each note, keyed by face value as text ("100", "50000" …). */
export type NoteCount = Record<string, number>;
export type CashCount = { USD: NoteCount; KHR: NoteCount };

const MAX_NOTES = 100_000;

/** A whole, positive number of notes; anything else counts as none. */
const cleanQty = (n: unknown): number => {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v > 0 ? Math.min(v, MAX_NOTES) : 0;
};

/** Keeps only real notes with whole, positive counts. The browser's total is never used. */
export function cleanCashCount(
  count: Partial<Record<string, unknown>> | undefined,
): CashCount {
  const pick = (currency: Currency): NoteCount => {
    const raw = (count?.[currency] ?? {}) as Record<string, unknown>;
    const notes: NoteCount = {};
    for (const face of DENOMINATIONS[currency]) {
      const qty = cleanQty(raw[String(face)]);
      if (qty > 0) notes[String(face)] = qty;
    }
    return notes;
  };
  return { USD: pick(Currency.USD), KHR: pick(Currency.KHR) };
}

/** Total of one currency in its minor units (USD cents, KHR riel). */
export function noteTotal(count: NoteCount, currency: Currency): number {
  const minorPerUnit = currency === Currency.USD ? 100 : 1;
  return DENOMINATIONS[currency].reduce(
    (sum, face) => sum + cleanQty(count[String(face)]) * face * minorPerUnit,
    0,
  );
}

/** Both currencies in the base currency's minor units. `rate` = riel per 1 USD. */
export function cashCountInBase(
  count: CashCount,
  base: Currency,
  rate: number,
): number {
  return totalsInBase(
    noteTotal(count.USD, Currency.USD),
    noteTotal(count.KHR, Currency.KHR),
    base,
    rate,
  );
}

/** Dollars (cents) plus riel in the base currency's minor units. `rate` = riel per 1 USD. */
export function totalsInBase(
  usdCents: number,
  riel: number,
  base: Currency,
  rate: number,
): number {
  const safeRate = rate > 0 ? rate : 4000;
  return base === Currency.USD
    ? usdCents + Math.round((riel / safeRate) * 100)
    : riel + Math.round((usdCents / 100) * safeRate);
}

/** Cash put into (IN) and taken out of (OUT) the drawer, summed apart. */
export const movementTotals = (
  rows: { kind: CashMovementKind; amount: number }[],
) =>
  rows.reduce(
    (sum, m) =>
      m.kind === CashMovementKind.IN
        ? { ...sum, cashIn: sum.cashIn + m.amount }
        : { ...sum, cashOut: sum.cashOut + m.amount },
    { cashIn: 0, cashOut: 0 },
  );

/**
 * Counted minus expected cash. Riel and dollars are converted at the shop rate and rounded to
 * cents, so a drawer that matches to the riel can still be a cent off: anything smaller than the
 * smallest note (100 ៛) is rounding, not money, and counts as no difference.
 */
export function cashDifference(
  counted: number,
  expected: number,
  base: Currency,
  rate: number,
): number {
  const raw = counted - expected;
  const inRiel = base === 'KHR' ? Math.abs(raw) : (Math.abs(raw) * rate) / 100;
  return inRiel < 100 ? 0 : raw;
}
