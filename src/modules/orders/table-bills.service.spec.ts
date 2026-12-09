/* eslint-disable */
import {
  BadRequestException,
  ConflictException,
} from '@nestjs/common';

import { TableBillsService } from './table-bills.service';

const event = (o: Record<string, unknown> = {}) =>
  ({
    eventId: 'evt_1',
    reference: 'BILL1',
    amount: 2200,
    currency: 'USD',
    status: 'SUCCESS',
    ...o,
  }) as any;

const order = (id: string, o: Record<string, unknown> = {}) => ({
  id,
  orderNo: `A-${id}`,
  tableId: 't-1',
  tableName: 'T1',
  total: 1100,
  currency: 'USD',
  payMode: 'LATER',
  paymentStatus: 'UNPAID',
  kitchenStatus: 'RECEIVED',
  clearedAt: null,
  ...o,
});

describe('TableBillsService', () => {
  let prisma: any;
  let tx: any;
  let audit: any;
  let service: TableBillsService;
  let bill: any;

  beforeEach(() => {
    bill = {
      id: 'b-1',
      branchId: 'br-1',
      tableName: 'T1',
      reference: 'BILL1',
      amount: 2200,
      currency: 'USD',
      status: 'PENDING',
      method: 'KHQR',
      createdById: 'u-1',
      orders: [{ order: order('1') }, { order: order('2') }],
    };
    tx = {
      tableBill: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn().mockResolvedValue({
          ...bill,
          tableId: 't-1',
          khqr: '',
          khqrMd5: '',
          expiresAt: null,
          paidAt: null,
          createdAt: new Date(),
          orders: [],
        }),
      },
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      payment: {
        updateMany: jest.fn(),
        findFirst: jest.fn().mockResolvedValue({ attempt: 1 }),
        create: jest.fn(),
      },
      orderEvent: { createMany: jest.fn() },
      paymentEvent: { create: jest.fn() },
    };
    prisma = {
      shiftClose: { findFirst: jest.fn().mockResolvedValue(null) },
      shiftStart: { findFirst: jest.fn().mockResolvedValue({ id: 's-1' }) },
      tableBill: {
        findUnique: jest.fn().mockResolvedValue(bill),
        updateMany: jest.fn(),
      },
      order: { findMany: jest.fn() },
      paymentEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    audit = { record: jest.fn() };
    service = new TableBillsService(
      prisma,
      { assertBranch: jest.fn() } as any,
      audit,
      { emit: jest.fn() } as any,
      { get: () => undefined } as any,
    );
  });

  describe('bank confirmation', () => {
    it('is not its business when the reference is not a bill', async () => {
      prisma.tableBill.findUnique.mockResolvedValue(null);
      expect(await service.processProviderEvent(event())).toBeNull();
    });

    it('rejects a different amount and changes nothing', async () => {
      expect(
        await service.processProviderEvent(event({ amount: 2100 })),
      ).toBe('REJECTED');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.paymentEvent.create.mock.calls[0][0].data).toMatchObject({
        tableBillId: 'b-1',
        reason: 'AMOUNT_MISMATCH',
      });
    });

    it('marks every order paid in one write, each with its own payment', async () => {
      expect(await service.processProviderEvent(event())).toBe('PROCESSED');
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.order.updateMany).toHaveBeenCalledTimes(2);
      expect(tx.payment.create).toHaveBeenCalledTimes(2);
      expect(tx.payment.create.mock.calls[0][0].data).toMatchObject({
        orderId: '1',
        method: 'KHQR',
        status: 'PAID',
        amount: 1100,
        attempt: 2,
        providerEventId: 'evt_1',
      });
      expect(tx.tableBill.updateMany.mock.calls[0][0].data).toMatchObject({
        status: 'PAID',
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'TABLE_BILL_PAID', actorId: 'u-1' }),
      );
    });

    it('still pays the rest when one order was paid another way, and says so', async () => {
      tx.order.updateMany
        .mockResolvedValueOnce({ count: 0 })
        .mockResolvedValueOnce({ count: 1 });
      expect(await service.processProviderEvent(event())).toBe('PROCESSED');
      expect(tx.payment.create).toHaveBeenCalledTimes(1);
      expect(tx.paymentEvent.create.mock.calls[0][0].data.reason).toBe(
        'PARTLY_ALREADY_PAID',
      );
    });

    it('handles the same bank event once', async () => {
      prisma.paymentEvent.findFirst.mockResolvedValue({ id: 'e-1' });
      expect(await service.processProviderEvent(event())).toBe('DUPLICATE');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('a bill already paid is never paid again', async () => {
      prisma.tableBill.findUnique.mockResolvedValue({ ...bill, status: 'PAID' });
      expect(await service.processProviderEvent(event())).toBe('DUPLICATE');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('a failed payment leaves the orders unpaid', async () => {
      expect(
        await service.processProviderEvent(event({ status: 'FAILED' })),
      ).toBe('PROCESSED');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.tableBill.updateMany.mock.calls[0][0].data).toEqual({
        status: 'FAILED',
      });
    });
  });

  describe('picking the orders', () => {
    it('refuses orders from two tables', async () => {
      prisma.order.findMany.mockResolvedValue([
        order('1'),
        order('2', { tableId: 't-2' }),
      ]);
      await expect(
        service.collectCash('br-1', ['1', '2'], { userId: 'u-1', role: 'STAFF' } as any),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses an order that is not waiting for money', async () => {
      prisma.order.findMany.mockResolvedValue([
        order('1'),
        order('2', { paymentStatus: 'PAID' }),
      ]);
      await expect(
        service.createKhqr('br-1', ['1', '2'], { userId: 'u-1', role: 'STAFF' } as any),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('cash: nothing is saved when one order was paid a moment ago', async () => {
      prisma.order.findMany.mockResolvedValue([order('1'), order('2')]);
      tx.order.updateMany
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce({ count: 0 });
      await expect(
        service.collectCash('br-1', ['1', '2'], { userId: 'u-1', role: 'STAFF' } as any),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(tx.tableBill.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('cash: every order paid, one audited bill', async () => {
      prisma.order.findMany.mockResolvedValue([order('1'), order('2')]);
      await service.collectCash('br-1', ['1', '2'], { userId: 'u-1', role: 'STAFF' } as any);
      expect(tx.payment.create).toHaveBeenCalledTimes(2);
      expect(tx.payment.create.mock.calls[1][0].data).toMatchObject({
        method: 'CASH',
        collectedById: 'u-1',
      });
      expect(tx.tableBill.create.mock.calls[0][0].data).toMatchObject({
        method: 'CASH',
        status: 'PAID',
        amount: 2200,
      });
      expect(audit.record).toHaveBeenCalledTimes(1);
    });
  });
});
