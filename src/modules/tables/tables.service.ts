import { randomBytes } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';

import { AuditService } from 'src/modules/audit/audit.service';
import { BranchAccessService } from 'src/modules/branches/branch-access.service';
import {
  BRANCH_SELECT,
  type BranchView,
  toBranchView,
} from 'src/modules/branches/branches.service';
import { ShopContextService } from 'src/modules/shops/shop-context.service';
import { PrismaService } from 'src/prisma/prisma.service';
import {
  CreateQrLinkDto,
  ListQrLinksQueryDto,
  QrLinkKind,
  UpdateQrLinkDto,
} from './dto/qr-link.dto';
import {
  CreateTableDto,
  ListTablesQueryDto,
  SetLayoutDto,
  UpdateTableDto,
} from './dto/table.dto';

/** The signed-in person; managers and staff only reach their own branches. */
export type TableActor = { userId: string; role?: Role };

const TABLE_SELECT = {
  id: true,
  branchId: true,
  kind: true,
  name: true,
  area: true,
  seats: true,
  layoutCol: true,
  layoutRow: true,
  token: true,
  tokenRegeneratedAt: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DiningTableSelect;

type TableRow = Prisma.DiningTableGetPayload<{ select: typeof TABLE_SELECT }>;

export type TableView = Omit<TableRow, 'layoutCol' | 'layoutRow'> & {
  layout: { col: number; row: number } | null;
};

const toView = ({ layoutCol, layoutRow, ...row }: TableRow): TableView => ({
  ...row,
  layout:
    layoutCol === null || layoutRow === null
      ? null
      : { col: layoutCol, row: layoutRow },
});

const QR_LINK_SELECT = {
  id: true,
  branchId: true,
  type: true,
  label: true,
  wifiName: true,
  wifiPassword: true,
  url: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.QrLinkSelect;

type QrLinkRow = Prisma.QrLinkGetPayload<{ select: typeof QR_LINK_SELECT }>;

/** What a guest's phone learns from a QR token: no ids of other rows, no token. */
export type PublicQrView = {
  table: Pick<TableView, 'id' | 'branchId' | 'kind' | 'name' | 'area'>;
  branch: Omit<BranchView, 'orderPrefix' | 'createdAt' | 'updatedAt'>;
};

/** 16 random bytes = 22 URL-safe characters (128 bits), unrelated to any id. */
export const newTableToken = () => randomBytes(16).toString('base64url');
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{22,64}$/;

const MAX_TABLES = 500;
const MAX_LINKS = 100;

const tableNotFound = () =>
  new NotFoundException({
    code: 'TABLE_NOT_FOUND',
    message: 'Table not found',
  });
const nameTaken = (name: string) =>
  new ConflictException({
    code: 'TABLE_NAME_TAKEN',
    message: `This branch already has a table called "${name}".`,
  });
const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';

const HTTP_URL = /^https?:\/\/[^\s/]+\.[^\s]+$/i;
const TELEGRAM =
  /^(?:@?[A-Za-z0-9_]{4,32}|(?:https?:\/\/)?t\.me\/[A-Za-z0-9_+/-]{1,100})$/i;

/**
 * Tables (and counter QRs) of the shop's branches, their QR tokens, the
 * table-map layout and the extra QR cards (WiFi, map, Facebook, Telegram).
 * Managers and staff only see and change the branches they work in.
 */
@Injectable()
export class TablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shops: ShopContextService,
    private readonly branchAccess: BranchAccessService,
    private readonly audit: AuditService,
  ) {}

  // ---- Tables

  async list(
    query: ListTablesQueryDto,
    actor: TableActor,
  ): Promise<TableView[]> {
    const where = await this.branchScope(query.branchId, actor);
    const rows = await this.prisma.diningTable.findMany({
      where: { ...where, deletedAt: null },
      orderBy: [{ kind: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      take: MAX_TABLES,
      select: TABLE_SELECT,
    });
    // T2 before T10.
    return rows
      .map(toView)
      .sort(
        (a, b) =>
          Number(a.kind === 'BRANCH') - Number(b.kind === 'BRANCH') ||
          a.name.localeCompare(b.name, undefined, { numeric: true }),
      );
  }

  async get(id: string, actor: TableActor): Promise<TableView> {
    return toView(await this.findRow(id, actor));
  }

  async create(dto: CreateTableDto, actor: TableActor): Promise<TableView> {
    await this.assertBranch(dto.branchId, actor);
    await this.assertNameFree(dto.branchId, dto.name);
    const kind = dto.kind ?? 'TABLE';
    try {
      const row = await this.prisma.diningTable.create({
        data: {
          branchId: dto.branchId,
          kind,
          name: dto.name,
          area: kind === 'TABLE' ? (dto.area ?? '') : '',
          seats: kind === 'TABLE' ? (dto.seats ?? 4) : 0,
          isActive: dto.isActive ?? true,
          token: newTableToken(),
        },
        select: TABLE_SELECT,
      });
      return toView(row);
    } catch (error) {
      if (isUniqueViolation(error)) throw nameTaken(dto.name);
      throw error;
    }
  }

  async update(
    id: string,
    dto: UpdateTableDto,
    actor: TableActor,
  ): Promise<TableView> {
    const current = await this.findRow(id, actor);
    if (
      dto.name !== undefined &&
      dto.name.toLowerCase() !== current.name.toLowerCase()
    ) {
      await this.assertNameFree(current.branchId, dto.name, id);
    }
    const counter = current.kind === 'BRANCH';
    try {
      const row = await this.prisma.diningTable.update({
        where: { id },
        data: {
          name: dto.name,
          area: counter ? undefined : dto.area,
          seats: counter ? undefined : dto.seats,
          isActive: dto.isActive,
          ...(dto.layout === undefined
            ? {}
            : {
                layoutCol: dto.layout?.col ?? null,
                layoutRow: dto.layout?.row ?? null,
              }),
        },
        select: TABLE_SELECT,
      });
      return toView(row);
    } catch (error) {
      if (isUniqueViolation(error)) throw nameTaken(dto.name ?? current.name);
      throw error;
    }
  }

  /** Several tables dragged on the map, saved together. */
  async setLayout(dto: SetLayoutDto, actor: TableActor): Promise<TableView[]> {
    const ids = [...new Set(dto.moves.map((m) => m.id))];
    if (ids.length !== dto.moves.length) {
      throw new BadRequestException({
        code: 'TABLE_LAYOUT_INVALID',
        message: 'Each table may appear once.',
      });
    }
    const where = await this.branchScope(undefined, actor);
    const found = await this.prisma.diningTable.count({
      where: { ...where, id: { in: ids }, deletedAt: null },
    });
    if (found !== ids.length) throw tableNotFound();
    const rows = await this.prisma.$transaction(
      dto.moves.map((m) =>
        this.prisma.diningTable.update({
          where: { id: m.id },
          data: { layoutCol: m.col, layoutRow: m.row },
          select: TABLE_SELECT,
        }),
      ),
    );
    return rows.map(toView);
  }

  /** Soft delete; orders keep pointing at it. Its QR stops working at once. */
  async remove(id: string, actor: TableActor): Promise<{ id: string }> {
    await this.findRow(id, actor);
    await this.prisma.diningTable.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
      select: { id: true },
    });
    return { id };
  }

  /** New token: the old printed QR code stops working immediately. */
  async regenerateToken(id: string, actor: TableActor): Promise<TableView> {
    await this.findRow(id, actor);
    const row = await this.prisma.diningTable.update({
      where: { id },
      data: { token: newTableToken(), tokenRegeneratedAt: new Date() },
      select: TABLE_SELECT,
    });
    // The token itself is never logged: it is what the QR code unlocks.
    await this.audit.record({
      actorId: actor.userId,
      branchId: row.branchId,
      action: 'QR_REGENERATE',
      target: row.name,
      summary: 'old printed QR stopped working',
    });
    return toView(row);
  }

  // ---- Public QR lookup (guest phones, no sign-in)

  /**
   * Only a live, active table of a live, active branch of an active shop
   * resolves. Anything else answers the same 404, so a guess reveals nothing.
   */
  async resolveToken(token: string): Promise<PublicQrView> {
    const invalid = new NotFoundException({
      code: 'QR_INVALID',
      message:
        'This QR code is not valid any more. Ask the staff for a new one.',
    });
    if (!TOKEN_FORMAT.test(token)) throw invalid;
    const row = await this.prisma.diningTable.findFirst({
      where: {
        token,
        deletedAt: null,
        isActive: true,
        branch: { deletedAt: null, isActive: true, shop: { isActive: true } },
      },
      select: {
        id: true,
        branchId: true,
        kind: true,
        name: true,
        area: true,
        branch: { select: BRANCH_SELECT },
      },
    });
    if (!row) throw invalid;
    const { branch, ...table } = row;
    const view = toBranchView(branch);
    const publicBranch: PublicQrView['branch'] = {
      id: view.id,
      name: view.name,
      nameKm: view.nameKm,
      address: view.address,
      phone: view.phone,
      openingHours: view.openingHours,
      dineIn: view.dineIn,
      takeaway: view.takeaway,
      pickup: view.pickup,
      prepTargetMinutes: view.prepTargetMinutes,
      taxPercent: view.taxPercent,
      servicePercent: view.servicePercent,
      isActive: view.isActive,
    };
    return { table, branch: publicBranch };
  }

  // ---- QR links (WiFi, map, Facebook, Telegram cards)

  async listLinks(
    query: ListQrLinksQueryDto,
    actor: TableActor,
  ): Promise<QrLinkRow[]> {
    const where = await this.branchScope(query.branchId, actor);
    return this.prisma.qrLink.findMany({
      where,
      orderBy: [{ type: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      take: MAX_LINKS,
      select: QR_LINK_SELECT,
    });
  }

  async createLink(
    dto: CreateQrLinkDto,
    actor: TableActor,
  ): Promise<QrLinkRow> {
    await this.assertBranch(dto.branchId, actor);
    const fields = this.linkFields(dto.type, dto);
    return this.prisma.qrLink.create({
      data: { branchId: dto.branchId, type: dto.type, ...fields },
      select: QR_LINK_SELECT,
    });
  }

  async updateLink(
    id: string,
    dto: UpdateQrLinkDto,
    actor: TableActor,
  ): Promise<QrLinkRow> {
    const current = await this.findLink(id, actor);
    const fields = this.linkFields(current.type, {
      ...current,
      ...this.defined(dto),
    });
    return this.prisma.qrLink.update({
      where: { id },
      data: fields,
      select: QR_LINK_SELECT,
    });
  }

  async removeLink(id: string, actor: TableActor): Promise<{ id: string }> {
    await this.findLink(id, actor);
    await this.prisma.qrLink.delete({ where: { id }, select: { id: true } });
    return { id };
  }

  // ---- Helpers

  private defined<T extends object>(dto: T): Partial<T> {
    return Object.fromEntries(
      Object.entries(dto).filter(([, v]) => v !== undefined),
    ) as Partial<T>;
  }

  /** Keeps only the fields the card type uses, and checks them. */
  private linkFields(
    type: QrLinkKind,
    input: {
      label?: string;
      wifiName?: string;
      wifiPassword?: string;
      url?: string;
    },
  ) {
    const label = input.label ?? '';
    if (type === 'WIFI') {
      const wifiName = input.wifiName ?? '';
      if (!wifiName) {
        throw new BadRequestException({
          code: 'QR_LINK_INVALID',
          message: 'Enter the WiFi network name.',
        });
      }
      return {
        label,
        wifiName,
        wifiPassword: input.wifiPassword ?? '',
        url: '',
      };
    }
    const url = input.url ?? '';
    const valid = type === 'TELEGRAM' ? TELEGRAM.test(url) : HTTP_URL.test(url);
    if (!valid) {
      throw new BadRequestException({
        code: 'QR_LINK_INVALID',
        message:
          type === 'TELEGRAM'
            ? 'Enter a Telegram @username or a t.me link.'
            : 'Enter a full link that starts with https://',
      });
    }
    return { label, wifiName: '', wifiPassword: '', url };
  }

  private async allowedBranchIds(actor: TableActor): Promise<string[] | null> {
    return this.branchAccess.branchIdsOf({
      id: actor.userId,
      role: actor.role ?? Role.STAFF,
    });
  }

  /** The shop's live branches the person may see, optionally one of them. */
  private async branchScope(branchId: string | undefined, actor: TableActor) {
    if (branchId) {
      await this.assertBranch(branchId, actor);
      return { branchId };
    }
    const shopId = await this.shops.currentShopId();
    const allowed = await this.allowedBranchIds(actor);
    return {
      branch: { shopId, deletedAt: null },
      ...(allowed === null ? {} : { branchId: { in: allowed } }),
    };
  }

  private async assertBranch(
    branchId: string,
    actor: TableActor,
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
    const allowed = await this.allowedBranchIds(actor);
    if (allowed !== null && !allowed.includes(branchId)) {
      throw new ForbiddenException({
        code: 'BRANCH_ACCESS_DENIED',
        message: 'You do not work in this branch',
      });
    }
  }

  private async assertNameFree(
    branchId: string,
    name: string,
    exceptId?: string,
  ) {
    const clash = await this.prisma.diningTable.findFirst({
      where: {
        branchId,
        deletedAt: null,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw nameTaken(name);
  }

  /** A live table of a live branch of this shop, in a branch the person works in. */
  private async findRow(id: string, actor: TableActor): Promise<TableRow> {
    const shopId = await this.shops.currentShopId();
    const row = await this.prisma.diningTable.findFirst({
      where: { id, deletedAt: null, branch: { shopId, deletedAt: null } },
      select: TABLE_SELECT,
    });
    if (!row) throw tableNotFound();
    await this.assertBranch(row.branchId, actor);
    return row;
  }

  private async findLink(id: string, actor: TableActor): Promise<QrLinkRow> {
    const shopId = await this.shops.currentShopId();
    const row = await this.prisma.qrLink.findFirst({
      where: { id, branch: { shopId, deletedAt: null } },
      select: QR_LINK_SELECT,
    });
    if (!row) {
      throw new NotFoundException({
        code: 'QR_LINK_NOT_FOUND',
        message: 'QR card not found',
      });
    }
    await this.assertBranch(row.branchId, actor);
    return row;
  }
}
