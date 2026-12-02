/* eslint-disable */
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { MenuVersionsService } from './menu-versions.service';

const SHOP = 'shop-1';
const category = (o: Record<string, unknown> = {}) => ({
  id: 'c-1', name: 'Coffee', nameKm: 'កាហ្វេ', sortOrder: 0, isActive: true, ...o,
});
const product = (o: Record<string, unknown> = {}) => ({
  id: 'p-1', categoryId: 'c-1', name: 'Latte', nameKm: 'ឡាតេ', description: '', descriptionKm: '',
  imageUrl: '/uploads/products/a.png', basePrice: 250, allergens: '', sortOrder: 0,
  variants: [], modifierGroups: [], ...o,
});
const group = (o: Record<string, unknown> = {}) => ({
  id: 'g-1', name: 'Sugar', nameKm: 'ស្ករ', required: true, minSelect: 1, maxSelect: 1,
  options: [{ id: 'o-1', name: 'Less', nameKm: 'តិច', priceDelta: 0 }], ...o,
});

describe('MenuVersionsService', () => {
  let prisma: any;
  let service: MenuVersionsService;

  beforeEach(() => {
    prisma = {
      category: { findMany: jest.fn().mockResolvedValue([category()]) },
      product: { findMany: jest.fn().mockResolvedValue([product()]) },
      modifierGroup: { findMany: jest.fn().mockResolvedValue([]) },
      menuVersion: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(({ data }) => Promise.resolve({ id: 'v-new', publishedAt: new Date(), ...data })),
      },
      user: { findUnique: jest.fn().mockResolvedValue({ fullName: 'Dara', email: 'd@x.test' }) },
    };
    const shops = { currentShopId: jest.fn().mockResolvedValue(SHOP) };
    service = new MenuVersionsService(prisma, shops as any, { record: jest.fn() } as any);
  });

  it('freezes only active rows of the current shop', async () => {
    await service.buildSnapshot(SHOP);
    expect(prisma.category.findMany.mock.calls[0][0].where).toEqual({ shopId: SHOP });
    expect(prisma.product.findMany.mock.calls[0][0].where).toEqual({ shopId: SHOP, deletedAt: null, isActive: true });
    const select = prisma.product.findMany.mock.calls[0][0].select;
    expect(select.variants.where).toEqual({ isActive: true });
  });

  it('leaves out categories with nothing in them and only takes the groups products use', async () => {
    prisma.category.findMany.mockResolvedValue([category(), category({ id: 'c-2', name: 'Empty' })]);
    prisma.product.findMany.mockResolvedValue([product({ modifierGroups: [{ groupId: 'g-1' }] })]);
    prisma.modifierGroup.findMany.mockResolvedValue([group()]);
    const { snapshot, issues } = await service.buildSnapshot(SHOP);
    expect(snapshot.categories.map((c) => c.id)).toEqual(['c-1']);
    expect(snapshot.categories[0]).not.toHaveProperty('isActive');
    expect(snapshot.products[0].modifierGroupIds).toEqual(['g-1']);
    expect(prisma.modifierGroup.findMany.mock.calls[0][0].where).toEqual({ shopId: SHOP, id: { in: ['g-1'] } });
    expect(snapshot.modifierGroups).toHaveLength(1);
    expect(issues).toEqual([]);
  });

  it('reports the same problems as the publish page', async () => {
    prisma.category.findMany.mockResolvedValue([category(), category({ id: 'c-off', isActive: false })]);
    prisma.product.findMany.mockResolvedValue([
      product({ id: 'p-free', name: 'Free', basePrice: 0 }),
      product({ id: 'p-size', name: 'Sizes', variants: [{ id: 'v', name: 'S', nameKm: '', price: 0 }] }),
      product({ id: 'p-hidden-cat', name: 'Hidden', categoryId: 'c-off' }),
      product({ id: 'p-plain', name: 'Plain', nameKm: '', imageUrl: null, modifierGroups: [{ groupId: 'g-1' }] }),
    ]);
    prisma.modifierGroup.findMany.mockResolvedValue([group({ options: [] })]);
    const { snapshot, issues } = await service.buildSnapshot(SHOP);
    expect(issues).toEqual(expect.arrayContaining([
      { level: 'error', code: 'NO_PRICE', target: 'Free' },
      { level: 'error', code: 'VARIANT_NO_PRICE', target: 'Sizes' },
      { level: 'error', code: 'INACTIVE_CATEGORY', target: 'Hidden' },
      { level: 'warning', code: 'NO_IMAGE', target: 'Plain' },
      { level: 'warning', code: 'MISSING_TRANSLATION', target: 'Plain' },
      { level: 'error', code: 'GROUP_NOT_ENOUGH_OPTIONS', target: 'Sugar' },
    ]));
    // A product in a switched-off category is never frozen.
    expect(snapshot.products.map((p) => p.id)).not.toContain('p-hidden-cat');
  });

  it('refuses to publish an empty menu or one with errors (400 with the problems)', async () => {
    prisma.product.findMany.mockResolvedValue([]);
    const error = await service.publish({ userId: 'u-1' }).catch((e) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.getResponse()).toMatchObject({ code: 'MENU_NOT_READY', details: [{ code: 'NO_PRODUCTS' }] });
    expect(prisma.menuVersion.create).not.toHaveBeenCalled();
  });

  it('publishes version 1 first, then the next number', async () => {
    const first = await service.publish({ userId: 'u-1' });
    const data = prisma.menuVersion.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      shopId: SHOP, version: 1, categoryCount: 1, productCount: 1, publishedById: 'u-1', publishedByName: 'Dara',
    });
    expect(first.version).toBe(1);

    // jsonb keeps keys in its own order; the comparison must not care.
    const stored = JSON.parse(JSON.stringify(data.snapshot), (_k, v) =>
      v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v);
    prisma.menuVersion.findFirst.mockResolvedValue({ version: 1, snapshot: stored });
    await expect(service.publish({ userId: 'u-1' })).rejects.toMatchObject({ response: { code: 'MENU_UNCHANGED' } });
    expect((await service.status()).hasChanges).toBe(false);

    prisma.product.findMany.mockResolvedValue([product({ basePrice: 300 })]);
    expect((await service.status())).toMatchObject({ latestVersion: 1, hasChanges: true });
    await service.publish({ userId: 'u-1' });
    expect(prisma.menuVersion.create.mock.calls[1][0].data.version).toBe(2);
  });

  it('answers 409 when two people publish the same number at once', async () => {
    prisma.menuVersion.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }),
    );
    await expect(service.publish({ userId: 'u-1' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('reads versions of the current shop only', async () => {
    await service.list();
    expect(prisma.menuVersion.findMany.mock.calls[0][0]).toMatchObject({ where: { shopId: SHOP }, orderBy: { version: 'desc' } });
    expect(prisma.menuVersion.findMany.mock.calls[0][0].select.snapshot).toBeUndefined();
    expect(await service.latest()).toBeNull();
    await expect(service.get('v-other')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.menuVersion.findFirst.mock.calls.at(-1)[0].where).toEqual({ id: 'v-other', shopId: SHOP });
  });
});
