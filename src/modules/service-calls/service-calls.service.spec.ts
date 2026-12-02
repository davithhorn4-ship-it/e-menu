/* eslint-disable */
import { HttpException, NotFoundException } from '@nestjs/common';

import { ServiceCallsService } from './service-calls.service';

const call = (o: Record<string, unknown> = {}) => ({
  id: 'c-1',
  branchId: 'b-1',
  tableId: 't-1',
  tableName: 'T1',
  reason: 'HELP',
  status: 'OPEN',
  handledAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  handledBy: null,
  ...o,
});

describe('ServiceCallsService', () => {
  let prisma: any;
  let access: any;
  let events: any;
  let service: ServiceCallsService;

  beforeEach(() => {
    prisma = {
      serviceCall: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(call()),
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue(
            call({ status: 'DONE', handledBy: { fullName: 'Kim Lina' } }),
          ),
        findMany: jest.fn().mockResolvedValue([call()]),
        create: jest.fn(({ data }) => Promise.resolve(call(data))),
        update: jest.fn(({ data }) => Promise.resolve(call(data))),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const tables = {
      resolveToken: jest.fn().mockResolvedValue({
        table: { id: 't-1', branchId: 'b-1', name: 'T1' },
      }),
    };
    access = {
      assertBranch: jest.fn(),
      branchWhere: jest.fn().mockResolvedValue({ branchId: { in: ['b-1'] } }),
    };
    events = { emit: jest.fn() };
    service = new ServiceCallsService(prisma, tables as any, access, events);
  });

  it('creates a call for the table the token belongs to', async () => {
    const view = await service.callFromTable('a'.repeat(22), 'BILL' as any);
    expect(prisma.serviceCall.create.mock.calls[0][0].data).toEqual({
      branchId: 'b-1',
      tableId: 't-1',
      tableName: 'T1',
      reason: 'BILL',
    });
    expect(view.handledBy).toBeNull();
    // The dashboards of that branch are told at once (no polling).
    expect(events.emit).toHaveBeenCalledWith('service-calls', 'b-1');
  });

  it('reuses the open call and only changes its reason', async () => {
    prisma.serviceCall.findFirst.mockResolvedValueOnce(
      call({ reason: 'HELP' }),
    );
    await service.callFromTable('a'.repeat(22), 'WATER' as any);
    expect(prisma.serviceCall.create).not.toHaveBeenCalled();
    expect(prisma.serviceCall.update.mock.calls[0][0].data).toEqual({
      reason: 'WATER',
    });
  });

  it('refuses a new call within the cooldown', async () => {
    prisma.serviceCall.findFirst
      .mockResolvedValueOnce(null) // no open call
      .mockResolvedValueOnce({ createdAt: new Date(Date.now() - 5_000) }); // last call 5 s ago
    await expect(
      service.callFromTable('a'.repeat(22), 'HELP' as any),
    ).rejects.toBeInstanceOf(HttpException);
  });

  it('staff mark done only in their branch, and the name is returned (not the id)', async () => {
    const view = await service.markDone('c-1', {
      userId: 'u-1',
      role: 'STAFF' as any,
    });
    expect(access.assertBranch).toHaveBeenCalledWith('b-1', {
      id: 'u-1',
      role: 'STAFF',
    });
    expect(prisma.serviceCall.updateMany.mock.calls[0][0].where).toEqual({
      id: 'c-1',
      status: 'OPEN',
    });
    expect(view.handledBy).toBe('Kim Lina');
  });

  it('answers 404 for an unknown call', async () => {
    prisma.serviceCall.findUnique.mockResolvedValue(null);
    await expect(
      service.markDone('c-9', { userId: 'u-1' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lists open calls oldest first by default', async () => {
    await service.list({}, { userId: 'u-1' });
    expect(prisma.serviceCall.findMany.mock.calls[0][0]).toMatchObject({
      where: { status: 'OPEN' },
      orderBy: { createdAt: 'asc' },
    });
  });
});
