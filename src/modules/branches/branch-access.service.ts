import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role, ShopRole } from '@prisma/client';

import { isFullAccess } from 'src/common/roles/role-groups';
import { ShopContextService } from 'src/modules/shops/shop-context.service';
import { PrismaService } from 'src/prisma/prisma.service';

/** Job in the shop for an account role (shop_members.role). */
const SHOP_ROLE: Record<Role, ShopRole> = {
  [Role.ADMIN]: ShopRole.OWNER,
  [Role.DEVELOPER]: ShopRole.OWNER,
  [Role.MANAGER]: ShopRole.BRANCH_MANAGER,
  [Role.STAFF]: ShopRole.CASHIER,
};

/** The signed-in person as most services receive it (from the JWT). */
export type BranchActor = { userId: string; role?: Role };

/** The shape branch checks need; a missing role counts as STAFF (least access). */
export const accessUser = (actor: BranchActor) => ({
  id: actor.userId,
  role: actor.role ?? Role.STAFF,
});

/**
 * Which branches a person works in (shop_members + shop_member_branches).
 *
 * ADMIN and DEVELOPER work in every branch: `branchIds` is null for them.
 * Everyone else works only in the branches linked to them; an empty list
 * means none yet. Deleted branches are never returned.
 */
@Injectable()
export class BranchAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shops: ShopContextService,
  ) {}

  /** null = every branch; otherwise the linked branch ids, oldest branch first. */
  async branchIdsOf(user: {
    id: string;
    role: Role;
  }): Promise<string[] | null> {
    const ids = (await this.branchIdsOfMany([user])).get(user.id);
    return ids === undefined ? [] : ids;
  }

  /** Same as branchIdsOf for many users with one query (lists). */
  async branchIdsOfMany(
    users: { id: string; role: Role }[],
  ): Promise<Map<string, string[] | null>> {
    const result = new Map<string, string[] | null>();
    const limited = users.filter((u) => !isFullAccess(u.role));
    for (const u of users) result.set(u.id, isFullAccess(u.role) ? null : []);
    if (!limited.length) return result;

    // No shop yet (fresh install): nobody works in a branch. Never fail a
    // sign-in (/auth/me) or a user list over it.
    const shopId = await this.shops.currentShopId().catch(() => null);
    if (!shopId) return result;
    const links = await this.prisma.shopMemberBranch.findMany({
      where: {
        member: { shopId, userId: { in: limited.map((u) => u.id) } },
        branch: { deletedAt: null },
      },
      select: { branchId: true, member: { select: { userId: true } } },
      orderBy: [{ branch: { createdAt: 'asc' } }, { branchId: 'asc' }],
    });
    for (const link of links) {
      result.get(link.member.userId)?.push(link.branchId);
    }
    return result;
  }

  /**
   * Replaces the branches a (non-owner) person works in. Every id must be a
   * branch of the current shop that is not deleted.
   */
  async setBranches(
    user: { id: string; role: Role },
    branchIds: string[],
  ): Promise<string[]> {
    if (isFullAccess(user.role)) {
      throw new BadRequestException({
        code: 'BRANCHES_NOT_NEEDED',
        message:
          'Admins work in every branch; branches are only set for managers and staff.',
      });
    }
    const shopId = await this.shops.currentShopId();
    const unique = [...new Set(branchIds)];
    const found = await this.prisma.branch.findMany({
      where: { shopId, deletedAt: null, id: { in: unique } },
      select: { id: true },
    });
    const known = new Set(found.map((b) => b.id));
    const missing = unique.filter((id) => !known.has(id));
    if (missing.length) {
      throw new BadRequestException({
        code: 'BRANCH_NOT_FOUND',
        message: `Unknown branch ids: ${missing.join(', ')}`,
      });
    }

    await this.prisma.$transaction(async (tx) => {
      const member = await tx.shopMember.upsert({
        where: { shopId_userId: { shopId, userId: user.id } },
        create: { shopId, userId: user.id, role: SHOP_ROLE[user.role] },
        update: { role: SHOP_ROLE[user.role] },
        select: { id: true },
      });
      await tx.shopMemberBranch.deleteMany({ where: { memberId: member.id } });
      if (unique.length) {
        await tx.shopMemberBranch.createMany({
          data: unique.map((branchId) => ({ memberId: member.id, branchId })),
        });
      }
    });
    return (await this.branchIdsOf(user)) ?? [];
  }

  /**
   * A live branch of the current shop that the person works in. Throws
   * BRANCH_NOT_FOUND (404) or BRANCH_ACCESS_DENIED (403).
   */
  async assertBranch(
    branchId: string,
    user: { id: string; role: Role },
  ): Promise<void> {
    const shopId = await this.shops.currentShopId();
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, shopId, deletedAt: null },
      select: { id: true },
    });
    if (!branch) {
      throw new NotFoundException({
        code: 'BRANCH_NOT_FOUND',
        message: 'Branch not found',
      });
    }
    const allowed = await this.branchIdsOf(user);
    if (allowed !== null && !allowed.includes(branchId)) {
      throw new ForbiddenException({
        code: 'BRANCH_ACCESS_DENIED',
        message: 'You do not work in this branch',
      });
    }
  }

  /**
   * Prisma `where` for rows that have a branchId: one branch (checked), or
   * every live branch of the shop the person may see.
   */
  async branchWhere(
    branchId: string | undefined,
    user: { id: string; role: Role },
  ): Promise<{ branchId: string | { in: string[] } }> {
    if (branchId) {
      await this.assertBranch(branchId, user);
      return { branchId };
    }
    const shopId = await this.shops.currentShopId();
    const allowed = await this.branchIdsOf(user);
    const live = await this.prisma.branch.findMany({
      where: { shopId, deletedAt: null },
      select: { id: true },
    });
    const ids = live
      .map((b) => b.id)
      .filter((id) => allowed === null || allowed.includes(id));
    return { branchId: { in: ids } };
  }
}
