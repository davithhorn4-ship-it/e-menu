/* eslint-disable */
import { createHmac } from 'node:crypto';

import { ConflictException, UnauthorizedException } from '@nestjs/common';

import { callbackSigningText, PaymentsService } from './payments.service';

const SECRET = 'test-webhook-secret-123456';
const event = (o: Record<string, unknown> = {}) =>
  ({
    eventId: 'evt_1',
    reference: 'ORD1',
    amount: 1250,
    currency: 'USD',
    status: 'SUCCESS',
    ...o,
  }) as any;

describe('PaymentsService callbacks', () => {
  let prisma: any;
  let tx: any;
  let service: PaymentsService;
  let order: any;

  beforeEach(() => {
    order = {
      id: 'o-1',
      payMode: 'NOW',
      paymentStatus: 'PENDING',
      kitchenStatus: 'NOT_RELEASED',
    };
    tx = {
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn(),
      },
      payment: { update: jest.fn() },
      orderEvent: { createMany: jest.fn() },
      paymentEvent: { create: jest.fn() },
      tableBill: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    prisma = {
      shiftClose: { findFirst: jest.fn().mockResolvedValue(null) },
      shiftStart: { findFirst: jest.fn().mockResolvedValue({ id: 's-1' }) },
      payment: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'p-1',
          amount: 1250,
          currency: 'USD',
          order,
        }),
      },
      paymentEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    const config = {
      get: (key: string) =>
        (({ KHQR_WEBHOOK_SECRET: SECRET, KHQR_DEMO_PAY: 'false' }) as any)[key],
    };
    service = new PaymentsService(
      prisma,
      {} as any,
      { record: jest.fn() } as any,
      { emit: jest.fn() } as any,
      config as any,
      {
        processProviderEvent: jest.fn().mockResolvedValue(null),
        expireStale: jest.fn(),
      } as any,
    );
  });

  it('marks paid and releases to the kitchen in one write', async () => {
    expect(await service.processProviderEvent(event())).toBe('PROCESSED');
    expect(tx.order.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'o-1' },
      data: { paymentStatus: 'PAID', kitchenStatus: 'RECEIVED' },
    });
    expect(
      tx.orderEvent.createMany.mock.calls[0][0].data.map((e: any) => e.type),
    ).toEqual(['PAID', 'RECEIVED']);
    expect(tx.paymentEvent.create.mock.calls[0][0].data).toMatchObject({
      result: 'PROCESSED',
      paymentId: 'p-1',
    });
  });

  it('rejects an unknown reference and a wrong amount', async () => {
    prisma.payment.findUnique.mockResolvedValueOnce(null);
    expect(await service.processProviderEvent(event())).toBe('REJECTED');
    expect(await service.processProviderEvent(event({ amount: 999 }))).toBe(
      'REJECTED',
    );
    expect(
      prisma.paymentEvent.create.mock.calls.map((c: any) => c[0].data.reason),
    ).toEqual(['UNKNOWN_REFERENCE', 'AMOUNT_MISMATCH']);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('changes nothing for the same event twice or an order already paid', async () => {
    prisma.paymentEvent.findFirst.mockResolvedValueOnce({ id: 'e-1' });
    expect(await service.processProviderEvent(event())).toBe('DUPLICATE');
    order.paymentStatus = 'PAID';
    expect(
      await service.processProviderEvent(event({ eventId: 'evt_2' })),
    ).toBe('DUPLICATE');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('a pay-later order whose KHQR failed goes back to unpaid', async () => {
    order.payMode = 'LATER';
    expect(
      await service.processProviderEvent(event({ status: 'FAILED' })),
    ).toBe('PROCESSED');
    expect(tx.order.update.mock.calls[0][0].data.paymentStatus).toBe('UNPAID');
  });

  it('accepts only a correct signature', async () => {
    const good = createHmac('sha256', SECRET)
      .update(callbackSigningText(event()))
      .digest('hex');
    expect(await service.handleWebhook(event(), good)).toBe('PROCESSED');
    await expect(service.handleWebhook(event(), 'bad')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      service.handleWebhook(event({ amount: 1 }), good),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('collect refuses an order that is not waiting for money', async () => {
    prisma.order = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'o-1',
        branchId: 'b-1',
        payMode: 'NOW',
        paymentStatus: 'PAID',
        payments: [],
      }),
    };
    (service as any).branchAccess = { assertBranch: jest.fn() };
    await expect(
      service.collect('o-1', 'CASH' as any, { userId: 'u-1' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('PaymentsService Bakong check', () => {
  const pending = { id: 'p-1', reference: 'ORD1', amount: 1250, currency: 'USD', khqrMd5: 'a'.repeat(32) };
  let prisma: any;
  let bakong: any;
  let service: PaymentsService;

  beforeEach(() => {
    prisma = {
      shiftClose: { findFirst: jest.fn().mockResolvedValue(null) },
      shiftStart: { findFirst: jest.fn().mockResolvedValue({ id: 's-1' }) },
      payment: {
        // The Bakong query (khqrMd5 set) finds the pending QR; nothing is stale to expire.
        findMany: jest.fn(async (args: any) => (args.where.khqrMd5 ? [pending] : [])),
      },
    };
    bakong = {
      enabled: true,
      findByMd5: jest.fn().mockResolvedValue({
        hash: 'h'.repeat(64), fromAccountId: 'guest@aba', toAccountId: 'b_restaurant@aclb', currency: 'USD', amountMinor: 1250,
      }),
    };
    service = new PaymentsService(prisma, {} as any, { record: jest.fn() } as any, { emit: jest.fn() } as any, { get: () => undefined } as any, { processProviderEvent: jest.fn().mockResolvedValue(null), expireStale: jest.fn() } as any, bakong);
    jest.spyOn(service, 'processProviderEvent').mockResolvedValue('PROCESSED' as any);
  });

  it('confirms a QR Bakong reports paid, through the callback checks', async () => {
    await service.expireStalePayments({ id: 'o-1' });
    expect(bakong.findByMd5).toHaveBeenCalledWith('a'.repeat(32));
    expect(service.processProviderEvent).toHaveBeenCalledWith({
      eventId: `bakong_${'h'.repeat(64)}`, reference: 'ORD1', amount: 1250, currency: 'USD', status: 'SUCCESS',
    });
    expect(prisma.payment.findMany.mock.calls[0][0].where).toMatchObject({ status: 'PENDING', method: 'KHQR', order: { id: 'o-1' } });
  });

  it('ignores money sent to another account', async () => {
    bakong.findByMd5.mockResolvedValue({ hash: 'x', fromAccountId: '', toAccountId: 'someone@aclb', currency: 'USD', amountMinor: 1250 });
    await service.expireStalePayments();
    expect(service.processProviderEvent).not.toHaveBeenCalled();
  });

  it('does nothing while Bakong has no payment', async () => {
    bakong.findByMd5.mockResolvedValue(null);
    await service.expireStalePayments();
    expect(service.processProviderEvent).not.toHaveBeenCalled();
  });

  it('asks about the same payment at most every few seconds', async () => {
    bakong.findByMd5.mockResolvedValue(null);
    await service.expireStalePayments();
    await service.expireStalePayments();
    expect(bakong.findByMd5).toHaveBeenCalledTimes(1);
  });

  it('never calls Bakong without a token', async () => {
    bakong.enabled = false;
    await service.expireStalePayments();
    expect(bakong.findByMd5).not.toHaveBeenCalled();
  });
});
