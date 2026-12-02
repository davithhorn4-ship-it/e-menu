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
import {
  CreateBranchDto,
  ListBranchesQueryDto,
  OpeningHourDto,
  UpdateBranchDto,
} from './dto/branch.dto';

/** Columns returned to clients. Counters, shop_id and deleted_at stay inside. */
export const BRANCH_SELECT = {
  id: true,
  name: true,
  nameKm: true,
  address: true,
  phone: true,
  openingHours: true,
  dineIn: true,
  takeaway: true,
  pickup: true,
  prepTargetMinutes: true,
  taxPercent: true,
  servicePercent: true,
  orderPrefix: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.BranchSelect;

type BranchRow = Prisma.BranchGetPayload<{ select: typeof BRANCH_SELECT }>;

export type OpeningHour = {
  day: number;
  open: string;
  close: string;
  closed: boolean;
};

/** A branch as JSON: percentages are numbers (or null = shop default). */
export type BranchView = Omit<
  BranchRow,
  'taxPercent' | 'servicePercent' | 'openingHours'
> & {
  taxPercent: number | null;
  servicePercent: number | null;
  openingHours: OpeningHour[];
};

export const toBranchView = (row: BranchRow): BranchView => ({
  ...row,
  openingHours: row.openingHours as OpeningHour[],
  taxPercent: row.taxPercent === null ? null : row.taxPercent.toNumber(),
  servicePercent:
    row.servicePercent === null ? null : row.servicePercent.toNumber(),
});

/** Every day 07:00-21:00. */
export const defaultOpeningHours = (): OpeningHour[] =>
  [0, 1, 2, 3, 4, 5, 6].map((day) => ({
    day,
    open: '07:00',
    close: '21:00',
    closed: false,
  }));

const MAX_LIST = 200;

const notFound = () =>
  new NotFoundException({
    code: 'BRANCH_NOT_FOUND',
    message: 'Branch not found',
  });

/**
 * Branches (restaurant locations) of the current shop. Every query is scoped
 * by shop_id and skips deleted branches. Delete is a soft delete: orders,
 * tables and reports will keep pointing at the branch.
 */
@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shops: ShopContextService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListBranchesQueryDto = {}): Promise<BranchView[]> {
    const shopId = await this.shops.currentShopId();
    const search = query.search?.trim();
    const rows = await this.prisma.branch.findMany({
      where: {
        shopId,
        deletedAt: null,
        ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { nameKm: { contains: search } },
                { address: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: BRANCH_SELECT,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: MAX_LIST,
    });
    return rows.map(toBranchView);
  }

  async get(id: string): Promise<BranchView> {
    return toBranchView(await this.findRow(id));
  }

  async create(dto: CreateBranchDto): Promise<BranchView> {
    const shopId = await this.shops.currentShopId();
    await this.assertNameFree(shopId, dto.name);
    const openingHours = dto.openingHours
      ? normalizeHours(dto.openingHours)
      : defaultOpeningHours();
    const orderPrefix = dto.orderPrefix ?? (await this.nextFreePrefix(shopId));

    try {
      const row = await this.prisma.branch.create({
        data: {
          shopId,
          name: dto.name,
          nameKm: dto.nameKm ?? '',
          address: dto.address ?? '',
          phone: dto.phone ?? '',
          openingHours,
          dineIn: dto.dineIn ?? true,
          takeaway: dto.takeaway ?? true,
          pickup: dto.pickup ?? false,
          prepTargetMinutes: dto.prepTargetMinutes ?? 15,
          taxPercent: dto.taxPercent ?? null,
          servicePercent: dto.servicePercent ?? null,
          orderPrefix,
          isActive: dto.isActive ?? true,
        },
        select: BRANCH_SELECT,
      });
      return toBranchView(row);
    } catch (error) {
      throw mapPrefixTaken(error);
    }
  }

  async update(id: string, dto: UpdateBranchDto): Promise<BranchView> {
    const current = await this.findRow(id);
    const shopId = await this.shops.currentShopId();
    if (dto.name !== undefined && dto.name !== current.name) {
      await this.assertNameFree(shopId, dto.name, id);
    }

    try {
      const row = await this.prisma.branch.update({
        where: { id },
        data: {
          name: dto.name,
          nameKm: dto.nameKm,
          address: dto.address,
          phone: dto.phone,
          openingHours: dto.openingHours
            ? normalizeHours(dto.openingHours)
            : undefined,
          dineIn: dto.dineIn,
          takeaway: dto.takeaway,
          pickup: dto.pickup,
          prepTargetMinutes: dto.prepTargetMinutes,
          // null is a real value here ("use the shop default").
          taxPercent: dto.taxPercent,
          servicePercent: dto.servicePercent,
          orderPrefix: dto.orderPrefix,
          isActive: dto.isActive,
        },
        select: BRANCH_SELECT,
      });
      return toBranchView(row);
    } catch (error) {
      throw mapPrefixTaken(error);
    }
  }

  /** Soft delete: hidden everywhere, but kept for orders and reports. */
  async remove(id: string, actorId: string): Promise<{ id: string }> {
    const branch = await this.findRow(id);
    await this.prisma.branch.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
      select: { id: true },
    });
    await this.audit.record({
      actorId,
      branchId: id,
      action: 'BRANCH_DELETE',
      target: branch.name,
    });
    return { id };
  }

  private async findRow(id: string): Promise<BranchRow> {
    const shopId = await this.shops.currentShopId();
    const row = await this.prisma.branch.findFirst({
      where: { id, shopId, deletedAt: null },
      select: BRANCH_SELECT,
    });
    if (!row) throw notFound();
    return row;
  }

  /** Names are unique among the shop's branches, ignoring upper/lower case. */
  private async assertNameFree(
    shopId: string,
    name: string,
    exceptId?: string,
  ) {
    const clash = await this.prisma.branch.findFirst({
      where: {
        shopId,
        deletedAt: null,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { NOT: { id: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) {
      throw new ConflictException({
        code: 'BRANCH_NAME_TAKEN',
        message: 'Another branch already has this name',
      });
    }
  }

  /** A, B, … Z, then A1, A2 … (deleted branches keep their prefix: old order numbers stay unique). */
  private async nextFreePrefix(shopId: string): Promise<string> {
    const used = new Set(
      (
        await this.prisma.branch.findMany({
          where: { shopId },
          select: { orderPrefix: true },
        })
      ).map((b) => b.orderPrefix),
    );
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    const candidates = [
      ...letters,
      ...letters.flatMap((l) =>
        Array.from({ length: 99 }, (_, i) => `${l}${i + 1}`),
      ),
    ];
    const free = candidates.find((p) => !used.has(p));
    if (!free) {
      throw new ConflictException({
        code: 'BRANCH_PREFIX_EXHAUSTED',
        message: 'No free order prefix left; send orderPrefix yourself.',
      });
    }
    return free;
  }
}

/** Exactly one entry per weekday, sorted Sunday → Saturday. */
function normalizeHours(hours: OpeningHourDto[]): OpeningHour[] {
  const days = new Set(hours.map((h) => h.day));
  if (days.size !== 7) {
    throw new BadRequestException({
      code: 'OPENING_HOURS_INVALID',
      message: 'openingHours needs one entry for each day 0-6 (0 = Sunday).',
    });
  }
  const open = hours.find((h) => !h.closed && h.open === h.close);
  if (open) {
    throw new BadRequestException({
      code: 'OPENING_HOURS_INVALID',
      message: `Day ${open.day}: open and close are the same time. Mark the day closed instead.`,
    });
  }
  return [...hours]
    .sort((a, b) => a.day - b.day)
    .map(({ day, open: o, close, closed }) => ({
      day,
      open: o,
      close,
      closed,
    }));
}

function mapPrefixTaken(error: unknown) {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    return new ConflictException({
      code: 'BRANCH_PREFIX_TAKEN',
      message:
        'Another branch (or a deleted one) already uses this order prefix.',
    });
  }
  return error;
}
