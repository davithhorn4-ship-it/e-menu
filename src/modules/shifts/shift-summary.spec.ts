/* eslint-disable */
import { cashCountInBase, cleanCashCount, noteTotal } from './cash-count';
import { summarizeShift } from './shift-summary';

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
});
