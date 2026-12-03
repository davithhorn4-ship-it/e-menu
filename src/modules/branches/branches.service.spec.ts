/* eslint-disable */
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { BranchesService, defaultOpeningHours } from './branches.service';

const SHOP = 'shop-1';
const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'b-1',
  name: 'Main Branch',
  nameKm: 'សាខាកណ្តាល',
  address: '',
  phone: '',
  openingHours: defaultOpeningHours(),
  dineIn: true,
  takeaway: true,
  pickup: false,
  prepTargetMinutes: 15,
  taxPercent: null as Prisma.Decimal | null,
  servicePercent: new Prisma.Decimal(5),
  orderPrefix: 'A',
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

const p2002 = () =>
  new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });

describe('BranchesService', () => {
  let prisma: any;
  let service: BranchesService;

  beforeEach(() => {
    prisma = {
      branch: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(({ data }) => Promise.resolve(row(data))),
        update: jest.fn(({ data }) =>
          Promise.resolve(row(Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)))),
        ),
      },
    };
    const shops = { currentShopId: jest.fn().mockResolvedValue(SHOP) };
    service = new BranchesService(prisma, shops as any, { record: jest.fn() } as any);
  });

  it('lists only the current shop and skips deleted branches', async () => {
    prisma.branch.findMany.mockResolvedValueOnce([row()]);
    const [b] = await service.list({ isActive: true });
    expect(prisma.branch.findMany.mock.calls[0][0].where).toMatchObject({ shopId: SHOP, deletedAt: null, isActive: true });
    expect(b.taxPercent).toBeNull();
    expect(b.servicePercent).toBe(5);
  });

  it('answers 404 for another shop or a deleted branch', async () => {
    await expect(service.get('x')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.branch.findFirst.mock.calls[0][0].where).toEqual({ id: 'x', shopId: SHOP, deletedAt: null });
  });

  it('creates with defaults: 7-day hours and the next free order prefix', async () => {
    prisma.branch.findMany.mockResolvedValueOnce([{ orderPrefix: 'A' }, { orderPrefix: 'B' }]);
    await service.create({ name: 'Riverside' });
    const data = prisma.branch.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ shopId: SHOP, orderPrefix: 'C', dineIn: true, pickup: false, taxPercent: null });
    expect(data.openingHours).toHaveLength(7);
  });

  it('refuses a duplicate name, ignoring case', async () => {
    prisma.branch.findFirst.mockResolvedValueOnce({ id: 'other' });
    await expect(service.create({ name: 'main branch' })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.branch.findFirst.mock.calls[0][0].where.name).toEqual({ equals: 'main branch', mode: 'insensitive' });
  });

  it('maps a taken order prefix to 409', async () => {
    prisma.branch.create.mockRejectedValueOnce(p2002());
    await expect(service.create({ name: 'X', orderPrefix: 'A' })).rejects.toMatchObject({
      response: { code: 'BRANCH_PREFIX_TAKEN' },
    });
  });

  it('needs one opening-hours entry per weekday', async () => {
    const hours = defaultOpeningHours();
    hours[6] = { ...hours[6], day: 0 };
    await expect(service.create({ name: 'X', openingHours: hours })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses an open day whose open and close are the same', async () => {
    const hours = defaultOpeningHours();
    hours[2] = { ...hours[2], open: '09:00', close: '09:00' };
    await expect(service.create({ name: 'X', openingHours: hours })).rejects.toMatchObject({
      response: { code: 'OPENING_HOURS_INVALID' },
    });
  });

  it('sorts opening hours Sunday first', async () => {
    await service.create({ name: 'X', orderPrefix: 'Z', openingHours: defaultOpeningHours().reverse() });
    expect(prisma.branch.create.mock.calls[0][0].data.openingHours.map((h: any) => h.day)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('update changes only sent fields; null tax means "use the shop default"', async () => {
    prisma.branch.findFirst.mockResolvedValueOnce(row({ taxPercent: new Prisma.Decimal(10) }));
    const b = await service.update('b-1', { taxPercent: null });
    const data = prisma.branch.update.mock.calls[0][0].data;
    expect(data.taxPercent).toBeNull();
    expect(data.name).toBeUndefined();
    expect(b.taxPercent).toBeNull();
  });

  it('delete is a soft delete', async () => {
    prisma.branch.findFirst.mockResolvedValueOnce(row());
    await service.remove('b-1', 'u-admin');
    const { data } = prisma.branch.update.mock.calls[0][0];
    expect(data.deletedAt).toBeInstanceOf(Date);
    expect(data.isActive).toBe(false);
  });
});
