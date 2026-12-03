/* eslint-disable */
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

import { diffChildren } from '../menu-dto.helpers';
import { assertRules, ModifierGroupsService } from './modifier-groups.service';

const SHOP = 'shop-1';
const opt = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, nameKm: '', priceDelta: 0, isActive: true, ...extra });
const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'g-1',
  name: 'Sugar level',
  nameKm: '',
  required: true,
  minSelect: 1,
  maxSelect: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
  options: [opt('o-1'), opt('o-2')],
  _count: { products: 0 },
  ...overrides,
});

describe('assertRules', () => {
  const two = [{}, {}];
  it('accepts a required single pick and an optional multi pick', () => {
    expect(() => assertRules(true, 1, 1, two)).not.toThrow();
    expect(() => assertRules(false, 0, 2, two)).not.toThrow();
  });
  it('refuses min > max, required with min 0, optional with min > 0', () => {
    expect(() => assertRules(true, 2, 1, two)).toThrow(BadRequestException);
    expect(() => assertRules(true, 0, 1, two)).toThrow(BadRequestException);
    expect(() => assertRules(false, 1, 1, two)).toThrow(BadRequestException);
  });
  it('refuses a minimum guests cannot reach with the switched-on options', () => {
    expect(() => assertRules(true, 2, 2, [{}, { isActive: false }])).toThrow(/only 1 option/);
  });
});

describe('diffChildren', () => {
  it('splits into create, update, delete and unknown ids', () => {
    const d = diffChildren([{ id: 'a' }, { id: 'b' }], [{ id: 'a' }, {}, { id: 'x' }]);
    expect(d.toUpdate.map((u) => u.item.id)).toEqual(['a']);
    expect(d.toCreate.map((c) => c.index)).toEqual([1]);
    expect(d.toDelete).toEqual(['b']);
    expect(d.unknown).toEqual(['x']);
  });
});

describe('ModifierGroupsService', () => {
  let prisma: any;
  let tx: any;
  let service: ModifierGroupsService;

  beforeEach(() => {
    tx = {
      modifierGroup: { update: jest.fn().mockResolvedValue({ id: 'g-1' }) },
      modifierOption: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({ id: 'o-1' }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma = {
      modifierGroup: {
        findMany: jest.fn().mockResolvedValue([row()]),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(({ data }) => Promise.resolve(row({ ...data, options: data.options.create }))),
        delete: jest.fn().mockResolvedValue({ id: 'g-1' }),
      },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    service = new ModifierGroupsService(prisma, { currentShopId: jest.fn().mockResolvedValue(SHOP) } as any);
  });

  it('lists the shop groups with how many products use them', async () => {
    const [g] = await service.list();
    expect(prisma.modifierGroup.findMany.mock.calls[0][0].where).toEqual({ shopId: SHOP });
    expect(g.productCount).toBe(0);
    expect(g).not.toHaveProperty('_count');
  });

  it('creates options in the order sent', async () => {
    await service.create({
      name: 'Ice', required: true, minSelect: 1, maxSelect: 1,
      options: [{ name: 'No ice' }, { name: 'Less ice', priceDelta: 0 }],
    });
    const created = prisma.modifierGroup.create.mock.calls[0][0].data.options.create;
    expect(created.map((o: any) => [o.name, o.sortOrder])).toEqual([['No ice', 0], ['Less ice', 1]]);
  });

  it('refuses a duplicate name, ignoring case', async () => {
    prisma.modifierGroup.findFirst.mockResolvedValueOnce({ id: 'other' });
    await expect(service.create({ name: 'sugar level', required: false, minSelect: 0, maxSelect: 1, options: [{ name: 'a' }] }))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('update keeps, edits, adds and removes options in one transaction', async () => {
    prisma.modifierGroup.findFirst.mockResolvedValue(row());
    await service.update('g-1', { options: [{ id: 'o-2', name: 'Normal' }, { name: 'Extra sweet', priceDelta: 25 }] });
    expect(tx.modifierOption.deleteMany).toHaveBeenCalledWith({ where: { groupId: 'g-1', id: { in: ['o-1'] } } });
    expect(tx.modifierOption.update.mock.calls[0][0]).toMatchObject({ where: { id: 'o-2' }, data: { name: 'Normal', sortOrder: 0 } });
    expect(tx.modifierOption.createMany.mock.calls[0][0].data[0]).toMatchObject({ groupId: 'g-1', name: 'Extra sweet', priceDelta: 25, sortOrder: 1 });
  });

  it('refuses an option id from another group', async () => {
    prisma.modifierGroup.findFirst.mockResolvedValue(row());
    await expect(service.update('g-1', { options: [{ id: 'foreign', name: 'x' }] })).rejects.toMatchObject({
      response: { code: 'MODIFIER_OPTION_NOT_FOUND' },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('checks the rules on the merged result', async () => {
    prisma.modifierGroup.findFirst.mockResolvedValue(row());
    await expect(service.update('g-1', { minSelect: 3, maxSelect: 3 })).rejects.toMatchObject({
      response: { code: 'MODIFIER_RULES_INVALID' },
    });
  });

  it('refuses to delete a group products still offer', async () => {
    prisma.modifierGroup.findFirst.mockResolvedValue(row({ _count: { products: 2 } }));
    await expect(service.remove('g-1')).rejects.toMatchObject({ response: { code: 'MODIFIER_GROUP_IN_USE' } });
    expect(prisma.modifierGroup.delete).not.toHaveBeenCalled();
  });

  it('answers 404 for a group of another shop', async () => {
    await expect(service.get('x')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.modifierGroup.findFirst.mock.calls[0][0].where).toEqual({ id: 'x', shopId: SHOP });
  });
});
