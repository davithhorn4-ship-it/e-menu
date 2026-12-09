import { BadRequestException } from '@nestjs/common';

import {
  allocateCashSplit,
  cashSplitValue,
  checkCashSplit,
} from './payment-rules';

const RATE = 4100;

describe('checkCashSplit', () => {
  it('is null when no dollars or riel are sent', () => {
    expect(checkCashSplit(2200, {}, 'USD', RATE)).toBeNull();
  });

  it('accepts dollars and riel that add up to the bill', () => {
    // $10 + 49,200 ៛ (= $12.00) for a $22.00 bill
    expect(
      checkCashSplit(2200, { cashUsd: 1000, cashKhr: 49200 }, 'USD', RATE),
    ).toEqual({ cashUsd: 1000, cashKhr: 49200 });
  });

  it('allows the 100 ៛ rounding of the smallest note', () => {
    // $2.20 = 9,020 ៛, paid as 9,000 ៛
    expect(checkCashSplit(220, { cashKhr: 9000 }, 'USD', RATE)).toEqual({
      cashUsd: 0,
      cashKhr: 9000,
    });
  });

  it('accepts change given in dollars (negative dollars kept)', () => {
    // $2.20 paid with 20,000 ៛, change $2.68 in dollars
    expect(
      checkCashSplit(220, { cashUsd: -268, cashKhr: 20000 }, 'USD', RATE),
    ).toEqual({ cashUsd: -268, cashKhr: 20000 });
  });

  it('rejects amounts that do not add up', () => {
    expect(() =>
      checkCashSplit(2200, { cashUsd: 1000, cashKhr: 4000 }, 'USD', RATE),
    ).toThrow(BadRequestException);
  });

  it('works for a riel shop', () => {
    expect(
      checkCashSplit(41000, { cashUsd: 500, cashKhr: 20500 }, 'KHR', RATE),
    ).toEqual({ cashUsd: 500, cashKhr: 20500 });
  });
});

describe('allocateCashSplit', () => {
  it('shares one split over several orders, adding up exactly', () => {
    const totals = [660, 440, 1100];
    const split = { cashUsd: 1000, cashKhr: 49200 };
    const parts = allocateCashSplit(totals, split, 'USD', RATE);
    expect(parts).toHaveLength(3);
    expect(parts.reduce((s, p) => s + p.cashUsd, 0)).toBe(1000);
    expect(parts.reduce((s, p) => s + p.cashKhr, 0)).toBe(49200);
    // dollars go first: the first order is paid in dollars only
    expect(parts[0]).toEqual({ cashUsd: 660, cashKhr: 0 });
    parts
      .slice(0, -1)
      .forEach((p, i) =>
        expect(
          Math.abs(cashSplitValue(p, 'USD', RATE) - totals[i]),
        ).toBeLessThanOrEqual(1),
      );
  });

  it('gives a single order the whole split', () => {
    const split = { cashUsd: -268, cashKhr: 20000 };
    expect(allocateCashSplit([220], split, 'USD', RATE)).toEqual([split]);
  });
});
