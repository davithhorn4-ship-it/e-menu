/* eslint-disable */
import { crc16, generateKhqr } from './khqr';
import { computeTotals, priceLines } from './pricing';

const P = '11111111-1111-4111-8111-111111111111';
const V_S = '22222222-2222-4222-8222-222222222222';
const V_L = '33333333-3333-4333-8333-333333333333';
const G = '44444444-4444-4444-8444-444444444444';
const O1 = '55555555-5555-4555-8555-555555555555';
const O2 = '66666666-6666-4666-8666-666666666666';
const P2 = '77777777-7777-4777-8777-777777777777';

const menu: any = {
  categories: [{ id: 'c1', name: 'Coffee', nameKm: 'កាហ្វេ', sortOrder: 1 }],
  products: [
    {
      id: P,
      categoryId: 'c1',
      name: 'Iced latte',
      nameKm: 'ឡាតេ',
      basePrice: 0,
      variants: [
        { id: V_S, name: 'Small', nameKm: 'តូច', price: 250 },
        { id: V_L, name: 'Large', nameKm: 'ធំ', price: 300 },
      ],
      modifierGroupIds: [G],
    },
    {
      id: P2,
      categoryId: 'c1',
      name: 'Espresso',
      nameKm: '',
      basePrice: 175,
      variants: [],
      modifierGroupIds: [],
    },
  ],
  modifierGroups: [
    {
      id: G,
      name: 'Sugar',
      nameKm: '',
      required: true,
      minSelect: 1,
      maxSelect: 1,
      options: [
        { id: O1, name: 'No sugar', nameKm: '', priceDelta: 0 },
        { id: O2, name: 'Extra shot', nameKm: '', priceDelta: 50 },
      ],
    },
  ],
};
const line = (o: Record<string, unknown> = {}) =>
  ({ productId: P, variantId: V_L, optionIds: [O2], quantity: 2, ...o }) as any;

describe('priceLines', () => {
  it('prices from the menu (size + options), never from the browser', () => {
    const res = priceLines(menu, new Map(), [line()]);
    expect(res.ok).toBe(true);
    const [item] = (res as any).items;
    expect(item).toMatchObject({
      unitPrice: 350,
      quantity: 2,
      lineTotal: 700,
      variantName: 'Large',
    });
    expect(item.options).toEqual([
      { optionId: O2, name: 'Extra shot', nameKm: '', priceDelta: 50 },
    ]);
  });

  it('uses the branch price when the product has no sizes', () => {
    const res = priceLines(
      menu,
      new Map([[P2, { price: 200, soldOut: false, hidden: false }]]),
      [{ productId: P2, variantId: null, optionIds: [], quantity: 1 }],
    );
    expect((res as any).items[0].unitPrice).toBe(200);
  });

  it('refuses sold out, hidden and unknown products', () => {
    const res = priceLines(
      menu,
      new Map([
        [P, { price: null, soldOut: true, hidden: false }],
        [P2, { price: null, soldOut: false, hidden: true }],
      ]),
      [
        line(),
        { productId: P2, variantId: null, optionIds: [], quantity: 1 },
        { productId: 'nope', variantId: null, optionIds: [], quantity: 1 },
      ],
    );
    expect(res).toEqual({
      ok: false,
      issues: [
        { code: 'ITEM_UNAVAILABLE', productId: P },
        { code: 'ITEM_UNAVAILABLE', productId: P2 },
        { code: 'ITEM_UNAVAILABLE', productId: 'nope' },
      ],
    });
  });

  it('refuses choices that break the option rules', () => {
    for (const bad of [
      line({ variantId: null }), // size required
      line({ optionIds: [] }), // required group
      line({ optionIds: [O1, O2] }), // max 1
      line({ optionIds: ['88888888-8888-4888-8888-888888888888'] }), // unknown option
      line({ quantity: 0 }),
      line({ quantity: 51 }),
    ]) {
      expect(priceLines(menu, new Map(), [bad])).toEqual({
        ok: false,
        issues: [{ code: 'ITEM_CHANGED', productId: P }],
      });
    }
  });

  it('refuses an empty cart', () => {
    expect(priceLines(menu, new Map(), [])).toEqual({
      ok: false,
      issues: [{ code: 'EMPTY_CART' }],
    });
  });
});

describe('computeTotals', () => {
  it('adds service, then tax on subtotal + service', () => {
    expect(computeTotals(1000, 10, 5, false)).toEqual({
      subtotal: 1000,
      service: 50,
      tax: 105,
      total: 1155,
    });
  });
  it('takes the tax out of prices that include it', () => {
    expect(computeTotals(1100, 10, 0, true)).toEqual({
      subtotal: 1100,
      service: 0,
      tax: 100,
      total: 1100,
    });
  });
});

describe('KHQR', () => {
  it('uses CRC-16/CCITT-FALSE', () => {
    expect(crc16('123456789')).toBe('29B1');
  });

  it('builds a dynamic code with the exact amount and a valid CRC', () => {
    const at = new Date('2026-11-20T08:00:00Z');
    const { qr, md5 } = generateKhqr({
      accountType: 'INDIVIDUAL',
      bakongAccountId: 'b_restaurant@aclb',
      merchantName: 'B E-MENU',
      merchantCity: 'Phnom Penh',
      currency: 'USD',
      amountMinor: 1250,
      billNumber: 'ORDTEST1',
      terminalLabel: 'T1',
      createdAt: at,
      expiresAt: new Date(at.getTime() + 600_000),
    });
    expect(qr.startsWith('000201010212')).toBe(true);
    expect(qr).toContain('540512.50');
    expect(qr).toContain('5303840');
    expect(crc16(qr.slice(0, -4))).toBe(qr.slice(-4));
    expect(md5).toMatch(/^[0-9a-f]{32}$/);
  });
});
