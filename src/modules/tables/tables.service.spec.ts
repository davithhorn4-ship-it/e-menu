/* eslint-disable */
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { newTableToken, TablesService } from './tables.service';

const SHOP = 'shop-1';
const B1 = '11111111-1111-4111-8111-111111111111';
const B2 = '22222222-2222-4222-8222-222222222222';
const row = (o: Record<string, unknown> = {}) => ({
  id: 't-1', branchId: B1, kind: 'TABLE', name: 'T1', area: '', seats: 4, layoutCol: null, layoutRow: null,
  token: 'a'.repeat(22), tokenRegeneratedAt: null, isActive: true, createdAt: new Date(), updatedAt: new Date(), ...o,
});
const admin = { userId: 'u-admin', role: 'ADMIN' as any };
const staff = { userId: 'u-staff', role: 'STAFF' as any };

describe('TablesService', () => {
  let prisma: any;
  let access: any;
  let service: TablesService;

  beforeEach(() => {
    prisma = {
      branch: { findFirst: jest.fn().mockResolvedValue({ id: B1 }) },
      diningTable: {
        findMany: jest.fn().mockResolvedValue([row({ name: 'T10' }), row({ name: 'Counter', kind: 'BRANCH' }), row({ name: 'T2' })]),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(1),
        create: jest.fn(({ data }) => Promise.resolve(row(data))),
        update: jest.fn(({ data }) => Promise.resolve(row(data))),
      },
      qrLink: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(({ data }) => Promise.resolve({ id: 'l-1', ...data })),
        update: jest.fn(({ data }) => Promise.resolve({ id: 'l-1', ...data })),
        delete: jest.fn().mockResolvedValue({ id: 'l-1' }),
      },
      $transaction: jest.fn((ops) => Promise.all(ops)),
    };
    access = { branchIdsOf: jest.fn(async (u: any) => (u.role === 'ADMIN' ? null : [B1])) };
    const shops = { currentShopId: jest.fn().mockResolvedValue(SHOP) };
    service = new TablesService(prisma, shops as any, access, { record: jest.fn() } as any);
  });

  it('makes long random URL-safe tokens', () => {
    const a = newTableToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(newTableToken()).not.toBe(a);
  });

  it('lists in natural order (T2 before T10, counters last)', async () => {
    const list = await service.list({}, admin);
    expect(list.map((t) => t.name)).toEqual(['T2', 'T10', 'Counter']);
    expect(prisma.diningTable.findMany.mock.calls[0][0].where).toEqual({ branch: { shopId: SHOP, deletedAt: null }, deletedAt: null });
  });

  it('staff only see their own branches', async () => {
    await service.list({}, staff);
    expect(prisma.diningTable.findMany.mock.calls[0][0].where).toMatchObject({ branchId: { in: [B1] } });
    await expect(service.list({ branchId: B2 }, staff)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('creates with a server token; counters get no area or seats', async () => {
    const t = await service.create({ branchId: B1, name: 'Counter', kind: 'BRANCH', area: 'x', seats: 9 }, admin);
    const data = prisma.diningTable.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ kind: 'BRANCH', area: '', seats: 0 });
    expect(data.token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(t.layout).toBeNull();
  });

  it('refuses a duplicate name in the same branch (any case)', async () => {
    prisma.diningTable.findFirst.mockResolvedValueOnce({ id: 'other' });
    await expect(service.create({ branchId: B1, name: 't1' }, admin)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.diningTable.findFirst.mock.calls[0][0].where.name).toEqual({ equals: 't1', mode: 'insensitive' });
  });

  it('turns a race on the unique index into 409', async () => {
    prisma.diningTable.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
    await expect(service.create({ branchId: B1, name: 'T1' }, admin)).rejects.toBeInstanceOf(ConflictException);
  });

  it('answers 404 for an unknown branch', async () => {
    prisma.branch.findFirst.mockResolvedValue(null);
    await expect(service.create({ branchId: B2, name: 'T1' }, admin)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('saves and clears the map spot', async () => {
    prisma.diningTable.findFirst.mockResolvedValueOnce(row());
    const moved = await service.update('t-1', { layout: { col: 2, row: 3 } }, admin);
    expect(prisma.diningTable.update.mock.calls[0][0].data).toMatchObject({ layoutCol: 2, layoutRow: 3 });
    expect(moved.layout).toEqual({ col: 2, row: 3 });
    prisma.diningTable.findFirst.mockResolvedValueOnce(row());
    await service.update('t-1', { layout: null }, admin);
    expect(prisma.diningTable.update.mock.calls[1][0].data).toMatchObject({ layoutCol: null, layoutRow: null });
  });

  it('a table in another branch is out of reach for staff', async () => {
    prisma.diningTable.findFirst.mockResolvedValueOnce(row({ branchId: B2 }));
    await expect(service.regenerateToken('t-1', staff)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.diningTable.update).not.toHaveBeenCalled();
  });

  it('regenerating gives a new token and records when', async () => {
    prisma.diningTable.findFirst.mockResolvedValueOnce(row());
    await service.regenerateToken('t-1', admin);
    const data = prisma.diningTable.update.mock.calls[0][0].data;
    expect(data.token).not.toBe('a'.repeat(22));
    expect(data.tokenRegeneratedAt).toBeInstanceOf(Date);
  });

  it('layout: every table must be reachable, each once', async () => {
    const id = '33333333-3333-4333-8333-333333333333';
    await expect(service.setLayout({ moves: [{ id, col: 0, row: 0 }, { id, col: 1, row: 0 }] }, admin)).rejects.toBeInstanceOf(BadRequestException);
    prisma.diningTable.count.mockResolvedValue(0);
    await expect(service.setLayout({ moves: [{ id, col: 0, row: 0 }] }, staff)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.diningTable.count.mock.calls[0][0].where).toMatchObject({ branchId: { in: [B1] }, id: { in: [id] } });
  });

  describe('public QR lookup', () => {
    it('rejects a malformed token without a query', async () => {
      await expect(service.resolveToken('short')).rejects.toMatchObject({ response: { code: 'QR_INVALID' } });
      expect(prisma.diningTable.findFirst).not.toHaveBeenCalled();
    });

    it('needs an active table, branch and shop', async () => {
      await expect(service.resolveToken('a'.repeat(22))).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.diningTable.findFirst.mock.calls[0][0].where).toEqual({
        token: 'a'.repeat(22), deletedAt: null, isActive: true,
        branch: { deletedAt: null, isActive: true, shop: { isActive: true } },
      });
    });

    it('returns the table and branch without the token or order prefix', async () => {
      prisma.diningTable.findFirst.mockResolvedValue({
        id: 't-1', branchId: B1, kind: 'TABLE', name: 'T1', area: '',
        branch: { id: B1, name: 'Main', nameKm: '', address: '', phone: '', openingHours: [], dineIn: true, takeaway: true, pickup: false,
          prepTargetMinutes: 15, taxPercent: null, servicePercent: null, orderPrefix: 'A', isActive: true, createdAt: new Date(), updatedAt: new Date() },
      });
      const view = await service.resolveToken('a'.repeat(22));
      expect(view.table).not.toHaveProperty('token');
      expect(view.branch).not.toHaveProperty('orderPrefix');
      expect(view.branch.name).toBe('Main');
    });
  });

  describe('QR cards', () => {
    it('WiFi needs a name and drops the link', async () => {
      await expect(service.createLink({ branchId: B1, type: 'WIFI', wifiName: '' }, admin)).rejects.toBeInstanceOf(BadRequestException);
      await service.createLink({ branchId: B1, type: 'WIFI', wifiName: 'Guest', wifiPassword: 'pw', url: 'https://x.com' }, admin);
      expect(prisma.qrLink.create.mock.calls[0][0].data).toMatchObject({ wifiName: 'Guest', wifiPassword: 'pw', url: '' });
    });

    it('links must be http(s); no javascript: or bare text', async () => {
      for (const url of ['javascript:alert(1)', 'maps', 'ftp://x.com']) {
        await expect(service.createLink({ branchId: B1, type: 'MAP', url }, admin)).rejects.toBeInstanceOf(BadRequestException);
      }
      await service.createLink({ branchId: B1, type: 'FACEBOOK', url: 'https://facebook.com/shop', wifiPassword: 'x' }, admin);
      expect(prisma.qrLink.create.mock.calls[0][0].data).toMatchObject({ url: 'https://facebook.com/shop', wifiPassword: '' });
    });

    it('Telegram takes @name or a t.me link', async () => {
      await service.createLink({ branchId: B1, type: 'TELEGRAM', url: '@brestaurant' }, admin);
      await service.createLink({ branchId: B1, type: 'TELEGRAM', url: 'https://t.me/brestaurant' }, admin);
      await expect(service.createLink({ branchId: B1, type: 'TELEGRAM', url: 'https://evil.com' }, admin)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('update keeps the type and checks the merged card', async () => {
      prisma.qrLink.findFirst.mockResolvedValue({ id: 'l-1', branchId: B1, type: 'MAP', label: 'Find us', wifiName: '', wifiPassword: '', url: 'https://maps.google.com' });
      await service.updateLink('l-1', { label: 'Here' }, admin);
      expect(prisma.qrLink.update.mock.calls[0][0].data).toMatchObject({ label: 'Here', url: 'https://maps.google.com' });
      await expect(service.updateLink('l-1', { url: 'nope' }, admin)).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
