/* eslint-disable */
import { ConflictException } from '@nestjs/common';

import { OrdersService } from './orders.service';

const row = (o: Record<string, unknown> = {}) => ({
  id: 'o-1',
  branchId: 'b-1',
  orderNo: 'A-0001',
  tableName: 'T1',
  currency: 'USD',
  total: 1000,
  paymentStatus: 'PAID',
  kitchenStatus: 'RECEIVED',
  kitchenPrintedAt: null,
  payments: [],
  events: [],
  items: [],
  menuVersion: null,
  ...o,
});

describe('OrdersService staff actions', () => {
  let prisma: any;
  let tx: any;
  let audit: any;
  let service: OrdersService;

  beforeEach(() => {
    tx = {
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      payment: { findFirst: jest.fn().mockResolvedValue({ id: 'p-1' }) },
      refund: { create: jest.fn() },
      orderEvent: { create: jest.fn() },
    };
    prisma = {
      order: {
        findUnique: jest.fn().mockResolvedValue(row()),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      orderEvent: { create: jest.fn(), createMany: jest.fn() },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    audit = { record: jest.fn() };
    const access = { assertBranch: jest.fn() };
    service = new OrdersService(
      prisma,
      access as any,
      { expireStalePayments: jest.fn() } as any,
      audit,
      { emit: jest.fn() } as any,
    );
  });

  it('clears only a paid, open order, and audits it', async () => {
    await service.clear('o-1', { userId: 'u-1' });
    expect(prisma.order.updateMany.mock.calls[0][0].where).toMatchObject({
      paymentStatus: { in: ['PAID', 'PART_REFUNDED', 'REFUNDED'] },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ORDER_CLEARED' }),
    );
    prisma.order.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.clear('o-1', { userId: 'u-1' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('refunds part, then refuses more than what is left', async () => {
    prisma.order.findUnique.mockResolvedValue(row({ refundedAmount: 0 }));
    await service.refund(
      'o-1',
      { amount: 400, reason: 'Late' },
      { userId: 'u-1' },
    );
    expect(tx.order.updateMany.mock.calls[0][0]).toEqual({
      where: { id: 'o-1', refundedAmount: 0 },
      data: { refundedAmount: 400, paymentStatus: 'PART_REFUNDED' },
    });
    expect(tx.refund.create).toHaveBeenCalled();

    prisma.order.findUnique.mockResolvedValue(
      row({ refundedAmount: 400, paymentStatus: 'PART_REFUNDED' }),
    );
    await expect(
      service.refund('o-1', { amount: 700, reason: 'x' }, { userId: 'u-1' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses a refund on an unpaid order, and when someone refunded meanwhile', async () => {
    prisma.order.findUnique.mockResolvedValue(
      row({ refundedAmount: 0, paymentStatus: 'UNPAID' }),
    );
    await expect(
      service.refund('o-1', { amount: 100, reason: 'x' }, { userId: 'u-1' }),
    ).rejects.toBeInstanceOf(ConflictException);

    prisma.order.findUnique.mockResolvedValue(row({ refundedAmount: 0 }));
    tx.order.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.refund('o-1', { amount: 100, reason: 'x' }, { userId: 'u-1' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('the first ticket claim wins; a second needs force', async () => {
    await service.claimTicket(
      'o-1',
      { startPreparing: true },
      { userId: 'u-1' },
    );
    expect(prisma.order.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'o-1', kitchenPrintedAt: null },
      data: { kitchenStatus: 'PREPARING' },
    });
    prisma.order.findUnique.mockResolvedValue(
      row({ kitchenPrintedAt: new Date() }),
    );
    await expect(
      service.claimTicket('o-1', {}, { userId: 'u-1' }),
    ).rejects.toBeInstanceOf(ConflictException);
    await service.claimTicket('o-1', { force: true }, { userId: 'u-1' });
  });

  it('kitchen moves one step at a time', async () => {
    await expect(
      service.changeKitchenStatus(
        'o-1',
        { status: 'READY' as any },
        { userId: 'u-1' },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    await service.changeKitchenStatus(
      'o-1',
      { status: 'PREPARING' as any },
      { userId: 'u-1' },
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'KITCHEN_STATUS',
        summary: 'RECEIVED → PREPARING',
      }),
    );
  });
});
