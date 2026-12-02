/* eslint-disable */
import { BadRequestException } from '@nestjs/common';
import { Role, ShopRole } from '@prisma/client';

import { BranchAccessService } from './branch-access.service';

const SHOP = 'shop-1';

describe('BranchAccessService', () => {
  let prisma: any;
  let tx: any;
  let shops: any;
  let service: BranchAccessService;

  beforeEach(() => {
    tx = {
      shopMember: { upsert: jest.fn().mockResolvedValue({ id: 'm-1' }) },
      shopMemberBranch: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    prisma = {
      shopMemberBranch: { findMany: jest.fn().mockResolvedValue([]) },
      branch: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((fn) => fn(tx)),
    };
    shops = { currentShopId: jest.fn().mockResolvedValue(SHOP) };
    service = new BranchAccessService(prisma, shops);
  });

  it('admins work in every branch (null) without a query', async () => {
    expect(await service.branchIdsOf({ id: 'a', role: Role.ADMIN })).toBeNull();
    expect(prisma.shopMemberBranch.findMany).not.toHaveBeenCalled();
  });

  it('reads the linked, non-deleted branches of the current shop', async () => {
    prisma.shopMemberBranch.findMany.mockResolvedValue([
      { branchId: 'b-1', member: { userId: 's' } },
      { branchId: 'b-2', member: { userId: 's' } },
    ]);
    const map = await service.branchIdsOfMany([
      { id: 's', role: Role.STAFF },
      { id: 'n', role: Role.MANAGER },
    ]);
    expect(map.get('s')).toEqual(['b-1', 'b-2']);
    expect(map.get('n')).toEqual([]);
    expect(prisma.shopMemberBranch.findMany.mock.calls[0][0].where).toEqual({
      member: { shopId: SHOP, userId: { in: ['s', 'n'] } },
      branch: { deletedAt: null },
    });
  });

  it('no shop yet: nobody has a branch, and nothing fails', async () => {
    shops.currentShopId.mockRejectedValue(new Error('SHOP_NOT_SET_UP'));
    expect(await service.branchIdsOf({ id: 's', role: Role.STAFF })).toEqual([]);
  });

  it('refuses setting branches for an admin', async () => {
    await expect(service.setBranches({ id: 'a', role: Role.DEVELOPER }, [])).rejects.toMatchObject({
      response: { code: 'BRANCHES_NOT_NEEDED' },
    });
  });

  it('refuses branches of another shop or deleted ones', async () => {
    prisma.branch.findMany.mockResolvedValue([{ id: 'b-1' }]);
    await expect(service.setBranches({ id: 's', role: Role.STAFF }, ['b-1', 'b-x'])).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.branch.findMany.mock.calls[0][0].where).toEqual({ shopId: SHOP, deletedAt: null, id: { in: ['b-1', 'b-x'] } });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('replaces the links and keeps the shop role in step with the account role', async () => {
    prisma.branch.findMany.mockResolvedValue([{ id: 'b-1' }]);
    await service.setBranches({ id: 's', role: Role.MANAGER }, ['b-1']);
    expect(tx.shopMember.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { shopId_userId: { shopId: SHOP, userId: 's' } },
      create: { shopId: SHOP, userId: 's', role: ShopRole.BRANCH_MANAGER },
      update: { role: ShopRole.BRANCH_MANAGER },
    }));
    expect(tx.shopMemberBranch.deleteMany).toHaveBeenCalledWith({ where: { memberId: 'm-1' } });
    expect(tx.shopMemberBranch.createMany).toHaveBeenCalledWith({ data: [{ memberId: 'm-1', branchId: 'b-1' }] });
  });

  it('an empty list removes every link', async () => {
    await service.setBranches({ id: 's', role: Role.STAFF }, []);
    expect(tx.shopMemberBranch.deleteMany).toHaveBeenCalled();
    expect(tx.shopMemberBranch.createMany).not.toHaveBeenCalled();
  });
});
