import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { AuditService } from 'src/modules/audit/audit.service';
import { ShopContextService } from 'src/modules/shops/shop-context.service';
import { PrismaService } from 'src/prisma/prisma.service';

// ---- What a published version holds (only what guests may see: active rows)

export type SnapshotCategory = {
  id: string;
  name: string;
  nameKm: string;
  sortOrder: number;
};
export type SnapshotVariant = {
  id: string;
  name: string;
  nameKm: string;
  price: number;
};
export type SnapshotProduct = {
  id: string;
  categoryId: string;
  name: string;
  nameKm: string;
  description: string;
  descriptionKm: string;
  imageUrl: string | null;
  basePrice: number;
  allergens: string;
  sortOrder: number;
  variants: SnapshotVariant[];
  modifierGroupIds: string[];
};
export type SnapshotOption = {
  id: string;
  name: string;
  nameKm: string;
  priceDelta: number;
};
export type SnapshotGroup = {
  id: string;
  name: string;
  nameKm: string;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  options: SnapshotOption[];
};
export type MenuSnapshot = {
  categories: SnapshotCategory[];
  products: SnapshotProduct[];
  modifierGroups: SnapshotGroup[];
};

/** Same codes as the frontend's validate.ts (MENU_PUBLISH.ISSUE_*). */
export type MenuIssueCode =
  | 'NO_PRODUCTS'
  | 'INACTIVE_CATEGORY'
  | 'NO_PRICE'
  | 'VARIANT_NO_PRICE'
  | 'GROUP_MIN_MAX'
  | 'GROUP_NOT_ENOUGH_OPTIONS'
  | 'NO_IMAGE'
  | 'MISSING_TRANSLATION';

export type MenuIssue = {
  level: 'error' | 'warning';
  code: MenuIssueCode;
  /** Name of the product or option group the issue is about. */
  target?: string;
};

export type PublishStatus = {
  /** null = never published. */
  latestVersion: number | null;
  /** The menu differs from the latest version (or nothing is published yet). */
  hasChanges: boolean;
  /** Errors block publishing; warnings do not. */
  issues: MenuIssue[];
};

const SUMMARY_SELECT = {
  id: true,
  version: true,
  categoryCount: true,
  productCount: true,
  publishedById: true,
  publishedByName: true,
  publishedAt: true,
} satisfies Prisma.MenuVersionSelect;

type SummaryRow = Prisma.MenuVersionGetPayload<{
  select: typeof SUMMARY_SELECT;
}>;

export type VersionSummary = SummaryRow;
export type VersionView = SummaryRow & { snapshot: MenuSnapshot };

const MAX_LIST = 200;

/** JSON with object keys sorted, so two snapshots compare equal whatever order jsonb keeps keys in. */
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
};

const label = (row: { name: string; nameKm: string }) =>
  row.name || row.nameKm || '?';

/**
 * Menu publishing. Editing categories, products and option groups changes a
 * draft; publishing freezes the guest-visible part of it as version 1, 2, 3…
 * Guests order from the latest version. Per-branch price, sold out and "not
 * sold here" stay live (branch_product_overrides) and are not frozen.
 */
@Injectable()
export class MenuVersionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shops: ShopContextService,
    private readonly audit: AuditService,
  ) {}

  /** What publishing now would do: checks, and whether anything changed. */
  async status(): Promise<PublishStatus> {
    const shopId = await this.shops.currentShopId();
    const [{ snapshot, issues }, latest] = await Promise.all([
      this.buildSnapshot(shopId),
      this.latestRow(shopId),
    ]);
    return {
      latestVersion: latest?.version ?? null,
      hasChanges: !latest || canonical(latest.snapshot) !== canonical(snapshot),
      issues,
    };
  }

  /** Freezes the current menu as the next version. */
  async publish(actor: { userId: string }): Promise<VersionView> {
    const shopId = await this.shops.currentShopId();
    const [{ snapshot, issues }, latest, user] = await Promise.all([
      this.buildSnapshot(shopId),
      this.latestRow(shopId),
      this.prisma.user.findUnique({
        where: { id: actor.userId },
        select: { fullName: true, email: true },
      }),
    ]);
    const errors = issues.filter((i) => i.level === 'error');
    if (errors.length) {
      throw new BadRequestException({
        code: 'MENU_NOT_READY',
        message: 'Fix the problems in the menu before publishing.',
        details: errors,
      });
    }
    if (latest && canonical(latest.snapshot) === canonical(snapshot)) {
      throw new ConflictException({
        code: 'MENU_UNCHANGED',
        message: `Nothing changed since version ${latest.version}.`,
      });
    }
    try {
      const row = await this.prisma.menuVersion.create({
        data: {
          shopId,
          version: (latest?.version ?? 0) + 1,
          snapshot,
          categoryCount: snapshot.categories.length,
          productCount: snapshot.products.length,
          publishedById: actor.userId,
          publishedByName: user?.fullName || user?.email || '',
        },
        select: { ...SUMMARY_SELECT, snapshot: true },
      });
      await this.audit.record({
        actorId: actor.userId,
        action: 'MENU_PUBLISH',
        target: `v${row.version}`,
        summary: `${row.categoryCount} categories, ${row.productCount} products`,
      });
      return row as VersionView;
    } catch (error) {
      // Someone else published the same number a moment ago.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException({
          code: 'PUBLISH_CONFLICT',
          message:
            'The menu was just published by someone else. Reload and try again.',
        });
      }
      throw error;
    }
  }

  /** History, newest first (without the snapshots). */
  async list(): Promise<VersionSummary[]> {
    const shopId = await this.shops.currentShopId();
    return this.prisma.menuVersion.findMany({
      where: { shopId },
      orderBy: { version: 'desc' },
      take: MAX_LIST,
      select: SUMMARY_SELECT,
    });
  }

  /** The version guests order from; null before the first publish. */
  async latest(): Promise<VersionView | null> {
    const shopId = await this.shops.currentShopId();
    return (await this.latestRow(shopId)) as VersionView | null;
  }

  async get(id: string): Promise<VersionView> {
    const shopId = await this.shops.currentShopId();
    const row = await this.prisma.menuVersion.findFirst({
      where: { id, shopId },
      select: { ...SUMMARY_SELECT, snapshot: true },
    });
    if (!row) {
      throw new NotFoundException({
        code: 'MENU_VERSION_NOT_FOUND',
        message: 'Menu version not found',
      });
    }
    return row as VersionView;
  }

  private latestRow(shopId: string) {
    return this.prisma.menuVersion.findFirst({
      where: { shopId },
      orderBy: { version: 'desc' },
      select: { ...SUMMARY_SELECT, snapshot: true },
    });
  }

  /**
   * The current menu as guests would get it, plus the publish checks. Only
   * active rows go in: active categories, active products in them, active
   * sizes and options, and the option groups those products use.
   */
  async buildSnapshot(
    shopId: string,
  ): Promise<{ snapshot: MenuSnapshot; issues: MenuIssue[] }> {
    const [categories, products] = await Promise.all([
      this.prisma.category.findMany({
        where: { shopId },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          nameKm: true,
          sortOrder: true,
          isActive: true,
        },
      }),
      this.prisma.product.findMany({
        where: { shopId, deletedAt: null, isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          categoryId: true,
          name: true,
          nameKm: true,
          description: true,
          descriptionKm: true,
          imageUrl: true,
          basePrice: true,
          allergens: true,
          sortOrder: true,
          variants: {
            where: { isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
            select: { id: true, name: true, nameKm: true, price: true },
          },
          modifierGroups: {
            orderBy: [{ sortOrder: 'asc' }],
            select: { groupId: true },
          },
        },
      }),
    ]);

    const issues: MenuIssue[] = [];
    if (!products.length) issues.push({ level: 'error', code: 'NO_PRODUCTS' });

    const categoryById = new Map(categories.map((c) => [c.id, c]));
    const listed = products.filter((p) => {
      const name = label(p);
      if (!categoryById.get(p.categoryId)?.isActive) {
        issues.push({
          level: 'error',
          code: 'INACTIVE_CATEGORY',
          target: name,
        });
        return false;
      }
      if (p.variants.length) {
        if (p.variants.some((v) => v.price <= 0)) {
          issues.push({
            level: 'error',
            code: 'VARIANT_NO_PRICE',
            target: name,
          });
        }
      } else if (p.basePrice <= 0) {
        issues.push({ level: 'error', code: 'NO_PRICE', target: name });
      }
      if (!p.imageUrl) {
        issues.push({ level: 'warning', code: 'NO_IMAGE', target: name });
      }
      if (!p.name.trim() || !p.nameKm.trim()) {
        issues.push({
          level: 'warning',
          code: 'MISSING_TRANSLATION',
          target: name,
        });
      }
      return true;
    });

    const usedGroupIds = [
      ...new Set(listed.flatMap((p) => p.modifierGroups.map((g) => g.groupId))),
    ];
    const groups = usedGroupIds.length
      ? await this.prisma.modifierGroup.findMany({
          where: { shopId, id: { in: usedGroupIds } },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            name: true,
            nameKm: true,
            required: true,
            minSelect: true,
            maxSelect: true,
            options: {
              where: { isActive: true },
              orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
              select: { id: true, name: true, nameKm: true, priceDelta: true },
            },
          },
        })
      : [];
    for (const g of groups) {
      const min = g.required ? Math.max(1, g.minSelect) : g.minSelect;
      if (min > g.maxSelect || g.maxSelect < 1) {
        issues.push({
          level: 'error',
          code: 'GROUP_MIN_MAX',
          target: label(g),
        });
      }
      if (g.options.length < Math.max(min, 1)) {
        issues.push({
          level: 'error',
          code: 'GROUP_NOT_ENOUGH_OPTIONS',
          target: label(g),
        });
      }
    }

    const listedCategoryIds = new Set(listed.map((p) => p.categoryId));
    const snapshot: MenuSnapshot = {
      categories: categories
        .filter((c) => c.isActive && listedCategoryIds.has(c.id))
        .map((c) => ({
          id: c.id,
          name: c.name,
          nameKm: c.nameKm,
          sortOrder: c.sortOrder,
        })),
      products: listed.map(({ modifierGroups, ...p }) => ({
        ...p,
        modifierGroupIds: modifierGroups.map((g) => g.groupId),
      })),
      modifierGroups: groups,
    };
    return { snapshot, issues };
  }
}
