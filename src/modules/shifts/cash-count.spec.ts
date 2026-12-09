import { cashDifference } from './cash-count';

describe('cashDifference', () => {
  it('ignores rounding below the smallest riel note', () => {
    // 72,600 ៛ counted ($17.71) against $17.70 expected
    expect(cashDifference(1771, 1770, 'USD', 4100)).toBe(0);
    expect(cashDifference(41050, 41000, 'KHR', 4100)).toBe(0);
  });

  it('keeps real differences', () => {
    expect(cashDifference(1775, 1770, 'USD', 4100)).toBe(5);
    expect(cashDifference(1700, 1770, 'USD', 4100)).toBe(-70);
    expect(cashDifference(41100, 41000, 'KHR', 4100)).toBe(100);
  });
});
