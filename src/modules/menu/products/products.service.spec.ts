/* eslint-disable */
import {
  BadRequestException,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';

import { ProductsService } from './products.service';

const SHOP = 'shop-1';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'p-1',
  categoryId: 'c-1',
  name: 'Iced latte',
  nameKm: '',
  description: '',
  descriptionKm: '',
  imageUrl: null as string | null,
  basePrice: 250,
  allergens: '',
  sortOrder: 0,
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  variants: [{ id: 'v-1', name: 'Small', nameKm: '', price: 200, isActive: true }],
  modifierGroups: [{ groupId: 'g-1' }],
  branchOverrides: [] as any[],
  ...overrides,
});

describe('ProductsService', () => {
  let prisma: any;
  let tx: any;
  let storage: any;
  let service: ProductsService;
  let branchAccess: any;

  beforeEach(() => {
    tx = {
      product: { update: jest.fn().mockResolvedValue({ id: 'p-1' }) },
      productVariant: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({ id: 'v-1' }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      productModifierGroup: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([row()]),
        findFirst: jest.fn().mockResolvedValue(row()),
        aggregate: jest.fn().mockResolvedValue({ _max: { sortOrder: 4 } }),
        create: jest.fn(({ data }) => Promise.resolve(row({ ...data, variants: [], modifierGroups: [] }))),
        update: jest.fn().mockResolvedValue({ id: 'p-1' }),
      },
      productModifierGroup: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      category: { findFirst: jest.fn().mockResolvedValue({ id: 'c-1' }) },
      branch: { findFirst: jest.fn().mockResolvedValue({ id: 'b-1' }) },
      branchProductOverride: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({ branchId: 'b-1' }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      modifierGroup: { findMany: jest.fn().mockResolvedValue([{ id: 'g-1' }]) },
      $queryRaw: jest.fn().mockResolvedValue([{ found: false }]),
      $transaction: jest.fn((arg) => (typeof arg === 'function' ? arg(tx) : Promise.all(arg))),
    };
    storage = {
      save: jest.fn().mockResolvedValue('/uploads/products/new.png'),
      remove: jest.fn().mockResolvedValue(undefined),
    };
    branchAccess = { branchIdsOf: jest.fn().mockResolvedValue(null) };
    service = new ProductsService(prisma, { currentShopId: jest.fn().mockResolvedValue(SHOP) } as any, storage, branchAccess);
  });

  it('lists live products of the shop with modifierGroupIds', async () => {
    const [p] = await service.list({ categoryId: 'c-1' });
    expect(prisma.product.findMany.mock.calls[0][0].where).toMatchObject({ shopId: SHOP, deletedAt: null, categoryId: 'c-1' });
    expect(p.modifierGroupIds).toEqual(['g-1']);
    expect(p).not.toHaveProperty('modifierGroups');
  });

  it('answers 404 for a deleted product or one of another shop', async () => {
    prisma.product.findFirst.mockResolvedValueOnce(null);
    await expect(service.get('x')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.product.findFirst.mock.calls[0][0].where).toEqual({ id: 'x', shopId: SHOP, deletedAt: null });
  });

  it('creates with sizes and groups in order, placed last in its category', async () => {
    await service.create({
      categoryId: 'c-1', name: 'Latte', basePrice: 0,
      variants: [{ name: 'S', price: 200 }, { name: 'L', price: 275 }],
      modifierGroupIds: ['g-1'],
    });
    const data = prisma.product.create.mock.calls[0][0].data;
    expect(data.sortOrder).toBe(5);
    expect(data.variants.create.map((v: any) => [v.name, v.sortOrder])).toEqual([['S', 0], ['L', 1]]);
    expect(data.modifierGroups.create).toEqual([{ groupId: 'g-1', sortOrder: 0 }]);
  });

  it('refuses a category or option group of another shop', async () => {
    prisma.category.findFirst.mockResolvedValueOnce(null);
    await expect(service.create({ categoryId: 'c-x', name: 'X' })).rejects.toMatchObject({ response: { code: 'CATEGORY_NOT_FOUND' } });
    prisma.modifierGroup.findMany.mockResolvedValueOnce([]);
    await expect(service.create({ categoryId: 'c-1', name: 'X', modifierGroupIds: ['g-x'] })).rejects.toMatchObject({
      response: { code: 'MODIFIER_GROUP_NOT_FOUND' },
    });
  });

  it('refuses a new imageUrl that is not an http(s) link, but keeps the stored one', async () => {
    await expect(service.create({ categoryId: 'c-1', name: 'X', imageUrl: '/uploads/users/a.png' })).rejects.toMatchObject({
      response: { code: 'IMAGE_URL_INVALID' },
    });
    prisma.product.findFirst.mockResolvedValue(row({ imageUrl: '/uploads/products/old.png' }));
    await service.update('p-1', { imageUrl: '/uploads/products/old.png' });
    expect(tx.product.update.mock.calls[0][0].data).not.toHaveProperty('imageUrl');
  });

  it('update replaces sizes (keep by id) and the group list in one transaction', async () => {
    await service.update('p-1', { variants: [{ name: 'Large', price: 300 }], modifierGroupIds: [] });
    expect(tx.productVariant.deleteMany).toHaveBeenCalledWith({ where: { productId: 'p-1', id: { in: ['v-1'] } } });
    expect(tx.productVariant.createMany.mock.calls[0][0].data[0]).toMatchObject({ productId: 'p-1', name: 'Large', price: 300 });
    expect(tx.productModifierGroup.deleteMany).toHaveBeenCalledWith({ where: { productId: 'p-1' } });
    expect(tx.productModifierGroup.createMany).not.toHaveBeenCalled();
  });

  it('refuses a size id from another product', async () => {
    await expect(service.update('p-1', { variants: [{ id: 'v-x', name: 'L', price: 1 }] })).rejects.toMatchObject({
      response: { code: 'PRODUCT_VARIANT_NOT_FOUND' },
    });
  });

  it('delete is a soft delete that frees its option groups', async () => {
    await service.remove('p-1');
    expect(prisma.productModifierGroup.deleteMany).toHaveBeenCalledWith({ where: { productId: 'p-1' } });
    expect(prisma.product.update.mock.calls[0][0].data).toMatchObject({ isActive: false });
    expect(prisma.product.update.mock.calls[0][0].data.deletedAt).toBeInstanceOf(Date);
  });

  it('stores an uploaded picture and removes the previous one', async () => {
    prisma.product.findFirst.mockResolvedValue(row({ imageUrl: '/uploads/products/old.png' }));
    await service.setImage('p-1', { buffer: PNG });
    expect(storage.save).toHaveBeenCalledWith('products', PNG, 'png');
    expect(storage.remove).toHaveBeenCalledWith('/uploads/products/old.png');
  });

  it('keeps the previous picture while a published menu version still shows it', async () => {
    prisma.product.findFirst.mockResolvedValue(row({ imageUrl: '/uploads/products/old.png' }));
    prisma.$queryRaw.mockResolvedValue([{ found: true }]);
    await service.setImage('p-1', { buffer: PNG });
    expect(storage.remove).not.toHaveBeenCalled();
    await service.removeImage('p-1');
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it('rejects a missing, too large or non-image picture', async () => {
    await expect(service.setImage('p-1', undefined)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setImage('p-1', { buffer: Buffer.alloc(2 * 1024 * 1024 + 1) })).rejects.toBeInstanceOf(PayloadTooLargeException);
    await expect(service.setImage('p-1', { buffer: Buffer.from('<svg/>') })).rejects.toBeInstanceOf(UnsupportedMediaTypeException);
    expect(storage.save).not.toHaveBeenCalled();
  });

  describe('branch overrides', () => {
    const staff = { userId: 'u-1', role: 'STAFF' as any };

    it('returns overrides keyed by branch id', async () => {
      prisma.product.findFirst.mockResolvedValueOnce(row({ branchOverrides: [{ branchId: 'b-1', price: null, soldOut: true, hidden: false }] }));
      const p = await service.get('p-1');
      expect(p.branchOverrides).toEqual({ 'b-1': { price: null, soldOut: true, hidden: false } });
    });

    it('merges a patch with the stored row and saves it', async () => {
      prisma.branchProductOverride.findUnique.mockResolvedValueOnce({ price: 300, soldOut: false, hidden: false });
      const saved = await service.setBranchOverride('p-1', 'b-1', { soldOut: true }, staff);
      expect(saved).toEqual({ branchId: 'b-1', price: 300, soldOut: true, hidden: false });
      expect(prisma.branchProductOverride.upsert.mock.calls[0][0].update).toEqual({ price: 300, soldOut: true, hidden: false });
    });

    it('back to all defaults removes the row', async () => {
      prisma.branchProductOverride.findUnique.mockResolvedValueOnce({ price: null, soldOut: true, hidden: false });
      await service.setBranchOverride('p-1', 'b-1', { soldOut: false }, staff);
      expect(prisma.branchProductOverride.deleteMany).toHaveBeenCalledWith({ where: { branchId: 'b-1', productId: 'p-1' } });
      expect(prisma.branchProductOverride.upsert).not.toHaveBeenCalled();
    });

    it('refuses a branch the person does not work in', async () => {
      branchAccess.branchIdsOf.mockResolvedValueOnce(['b-2']);
      await expect(service.setBranchOverride('p-1', 'b-1', { soldOut: true }, staff)).rejects.toMatchObject({
        response: { code: 'BRANCH_ACCESS_DENIED' },
      });
      expect(prisma.branchProductOverride.upsert).not.toHaveBeenCalled();
    });

    it('refuses a deleted branch or one of another shop', async () => {
      prisma.branch.findFirst.mockResolvedValueOnce(null);
      await expect(service.setBranchOverride('p-1', 'b-x', { hidden: true }, staff)).rejects.toMatchObject({
        response: { code: 'BRANCH_NOT_FOUND' },
      });
      expect(prisma.branch.findFirst.mock.calls[0][0].where).toEqual({ id: 'b-x', shopId: SHOP, deletedAt: null });
    });
  });
});
