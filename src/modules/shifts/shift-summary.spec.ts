/* eslint-disable */
import {
  cashCountInBase,
  cleanCashCount,
  movementTotals,
  noteTotal,
  totalsInBase,
} from './cash-count';
import { shiftWindowStart, summarizeShift } from './shift-summary';

describe('summarizeShift', () => {
  it('splits cash and KHQR and takes refunds off net and collected', () => {
    const s = summarizeShift(
      [
        {
          id: 'o1',
          subtotal: 1000,
          tax: 100,
          service: 0,
          total: 1100,
          method: 'CASH' as any,
        },
        {
          id: 'o2',
          subtotal: 500,
          tax: 50,
          service: 0,
          total: 550,
          method: 'KHQR' as any,
        },
      ],
      [
        { amount: 200, method: 'CASH' as any },
        { amount: 50, method: 'KHQR' as any },
      ],
      [{ total: 300 }],
    );
    expect(s).toEqual({
      orderIds: ['o1', 'o2'],
      paidOrders: 2,
      gross: 1500,
      tax: 150,
      service: 0,
      cashSales: 1100,
      cashSalesUsd: 1100,
      cashSalesKhr: 0,
      khqrSales: 550,
      refunds: 250,
      cashRefunds: 200,
      net: 1250,
      collected: 1400,
      unpaidOrders: 1,
      unpaidTotal: 300,
    });
  });

  it('is all zeros for an empty shift', () => {
    expect(summarizeShift([], [], []).collected).toBe(0);
  });
});

describe('cash count', () => {
  it('keeps only real notes with whole positive counts', () => {
    expect(
      cleanCashCount({
        USD: { '20': 2, '3': 5, '1': -1 },
        KHR: { '10000': '4.7' },
      }),
    ).toEqual({
      USD: { '20': 2 },
      KHR: { '10000': 4 },
    });
  });

  it('adds up in minor units', () => {
    expect(noteTotal({ '20': 2, '1': 3 }, 'USD' as any)).toBe(4300);
    expect(noteTotal({ '10000': 2 }, 'KHR' as any)).toBe(20000);
  });

  it('converts riel into the dollar total at the shop rate', () => {
    expect(
      cashCountInBase(
        { USD: { '10': 1 }, KHR: { '20000': 1 } },
        'USD' as any,
        4000,
      ),
    ).toBe(1500);
    expect(
      cashCountInBase(
        { USD: { '1': 1 }, KHR: { '1000': 1 } },
        'KHR' as any,
        4100,
      ),
    ).toBe(5100);
  });

  it('converts typed dollar and riel totals the same way as notes', () => {
    // $12.50 and 8,000 ៛ at 4,000 ៛ = $1 → $14.50
    expect(totalsInBase(1250, 8000, 'USD' as any, 4000)).toBe(1450);
    // In a riel shop: $1.25 at 4,100 → 5,125 ៛, plus 500 ៛
    expect(totalsInBase(125, 500, 'KHR' as any, 4100)).toBe(5625);
  });
});

describe('movementTotals', () => {
  it('sums cash in and cash out apart', () => {
    expect(
      movementTotals([
        { kind: 'IN', amount: 2000 },
        { kind: 'OUT', amount: 500 },
        { kind: 'OUT', amount: 250 },
      ]),
    ).toEqual({ cashIn: 2000, cashOut: 750 });
    expect(movementTotals([])).toEqual({ cashIn: 0, cashOut: 0 });
  });
});

describe('summarizeShift cash by currency', () => {
  const base = { subtotal: 0, tax: 0, service: 0 };
  it('uses the recorded dollars and riel, else the order currency', () => {
    const s = summarizeShift(
      [
        { ...base, id: 'a', total: 2200, method: 'CASH', currency: 'USD', cashUsd: 1000, cashKhr: 49200 },
        { ...base, id: 'b', total: 500, method: 'CASH', currency: 'USD' },
        { ...base, id: 'c', total: 800, method: 'KHQR', currency: 'USD' },
      ],
      [],
      [],
    );
    expect(s.cashSales).toBe(2700);
    expect(s.cashSalesUsd).toBe(1500);
    expect(s.cashSalesKhr).toBe(49200);
  });
});

describe('shiftWindowStart', () => {
  const now = new Date(2026, 11, 9, 9, 30);
  const midnight = (d: Date) => {
    const m = new Date(d);
    m.setHours(0, 0, 0, 0);
    return m;
  };

  it('starts at the last close', () => {
    const closed = new Date(2026, 11, 8, 22, 0);
    expect(shiftWindowStart(closed, new Date(2026, 11, 9, 7, 0), now)).toBe(closed);
  });

  it('keeps a shift left open overnight: the day its drawer opened', () => {
    const opened = new Date(2026, 11, 8, 15, 38);
    expect(shiftWindowStart(null, opened, now)).toEqual(midnight(opened));
  });

  it('starts today when nothing was opened or closed', () => {
    expect(shiftWindowStart(null, null, now)).toEqual(midnight(now));
  });
});

