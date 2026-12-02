/* eslint-disable */
import { AuditService } from './audit.service';

describe('AuditService', () => {
  let prisma: any;
  let service: AuditService;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ fullName: 'Sok Dara', email: 'owner@demo.com' }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 'a-1' }) },
    };
    const shops = { currentShopId: jest.fn().mockResolvedValue('shop-1') };
    service = new AuditService(prisma, shops as any);
  });

  it('writes the entry with the actor name as a snapshot', async () => {
    await service.record({
      actorId: 'u-1',
      branchId: 'b-1',
      action: 'SHIFT_CLOSED',
      target: 'Z-A-0001',
      summary: '$12.00',
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: {
        shopId: 'shop-1',
        branchId: 'b-1',
        actorId: 'u-1',
        actorName: 'Sok Dara',
        action: 'SHIFT_CLOSED',
        target: 'Z-A-0001',
        summary: '$12.00',
      },
    });
  });

  it('cuts long text to the column sizes', async () => {
    await service.record({
      actorId: 'u-1',
      action: 'MENU_PUBLISH',
      summary: 'x'.repeat(400),
    });
    expect(prisma.auditLog.create.mock.calls[0][0].data.summary).toHaveLength(
      300,
    );
    expect(prisma.auditLog.create.mock.calls[0][0].data.branchId).toBeNull();
  });

  it('never throws when the write fails', async () => {
    prisma.auditLog.create.mockRejectedValue(new Error('db down'));
    await expect(
      service.record({ actorId: 'u-1', action: 'MENU_PUBLISH' }),
    ).resolves.toBeUndefined();
  });
});
