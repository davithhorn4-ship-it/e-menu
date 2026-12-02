import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { ShopContextService } from 'src/modules/shops/shop-context.service';
import { PrismaService } from 'src/prisma/prisma.service';
import { diffChildren } from '../menu-dto.helpers';
import {
  CreateModifierGroupDto,
  ModifierOptionDto,
  UpdateModifierGroupDto,
} from './dto/modifier-group.dto';

const GROUP_SELECT = {
  id: true,
  name: true,
  nameKm: true,
  required: true,
  minSelect: true,
  maxSelect: true,
  createdAt: true,
  updatedAt: true,
  options: {
    select: {
      id: true,
      name: true,
      nameKm: true,
      priceDelta: true,
      isActive: true,
    },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  },
  _count: { select: { products: true } },
} satisfies Prisma.ModifierGroupSelect;

type GroupRow = Prisma.ModifierGroupGetPayload<{ select: typeof GROUP_SELECT }>;

/** A group as JSON; productCount = products that offer it. */
export type ModifierGroupView = Omit<GroupRow, '_count'> & {
  productCount: number;
};

const toView = ({ _count, ...row }: GroupRow): ModifierGroupView => ({
  ...row,
  productCount: _count.products,
});

const notFound = () =>
  new NotFoundException({
    code: 'MODIFIER_GROUP_NOT_FOUND',
    message: 'Option group not found',
  });

const nameTaken = () =>
  new ConflictException({
    code: 'MODIFIER_GROUP_NAME_TAKEN',
    message: 'Another option group already has this name',
  });

const optionData = (o: ModifierOptionDto, index: number) => ({
  name: o.name,
  nameKm: o.nameKm ?? '',
  priceDelta: o.priceDelta ?? 0,
  isActive: o.isActive ?? true,
  sortOrder: index,
});

/**
 * Option groups ("Sugar level", "Toppings") of the current shop and their
 * options. Products link to groups; a linked group cannot be deleted.
 */
@Injectable()
export class ModifierGroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shops: ShopContextService,
  ) {}

  async list(): Promise<ModifierGroupView[]> {
    const shopId = await this.shops.currentShopId();
    const rows = await this.prisma.modifierGroup.findMany({
      where: { shopId },
      select: GROUP_SELECT,
      orderBy: [{ name: 'asc' }],
      take: 500,
    });
    return rows.map(toView);
  }

  async get(id: string): Promise<ModifierGroupView> {
    return toView(await this.findRow(id));
  }

  async create(dto: CreateModifierGroupDto): Promise<ModifierGroupView> {
    const shopId = await this.shops.currentShopId();
    assertRules(dto.required, dto.minSelect, dto.maxSelect, dto.options);
    await this.assertNameFree(shopId, dto.name);
    try {
      const row = await this.prisma.modifierGroup.create({
        data: {
          shopId,
          name: dto.name,
          nameKm: dto.nameKm ?? '',
          required: dto.required,
          minSelect: dto.minSelect,
          maxSelect: dto.maxSelect,
          options: { create: dto.options.map(optionData) },
        },
        select: GROUP_SELECT,
      });
      return toView(row);
    } catch (error) {
      throw mapUnique(error);
    }
  }

  async update(
    id: string,
    dto: UpdateModifierGroupDto,
  ): Promise<ModifierGroupView> {
    const current = await this.findRow(id);
    const shopId = await this.shops.currentShopId();
    // Rules are checked on the result: the stored values plus what changes.
    const options = dto.options ?? current.options;
    assertRules(
      dto.required ?? current.required,
      dto.minSelect ?? current.minSelect,
      dto.maxSelect ?? current.maxSelect,
      options,
    );
    if (dto.name !== undefined && dto.name !== current.name) {
      await this.assertNameFree(shopId, dto.name, id);
    }

    const diff = dto.options
      ? diffChildren(current.options, dto.options)
      : null;
    if (diff?.unknown.length) {
      throw new BadRequestException({
        code: 'MODIFIER_OPTION_NOT_FOUND',
        message: `These option ids are not in this group: ${diff.unknown.join(', ')}`,
      });
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.modifierGroup.update({
          where: { id },
          data: {
            name: dto.name,
            nameKm: dto.nameKm,
            required: dto.required,
            minSelect: dto.minSelect,
            maxSelect: dto.maxSelect,
          },
          select: { id: true },
        });
        if (!diff) return;
        if (diff.toDelete.length) {
          await tx.modifierOption.deleteMany({
            where: { groupId: id, id: { in: diff.toDelete } },
          });
        }
        for (const { item, index } of diff.toUpdate) {
          await tx.modifierOption.update({
            where: { id: item.id },
            data: optionData(item, index),
            select: { id: true },
          });
        }
        if (diff.toCreate.length) {
          await tx.modifierOption.createMany({
            data: diff.toCreate.map(({ item, index }) => ({
              groupId: id,
              ...optionData(item, index),
            })),
          });
        }
      });
    } catch (error) {
      throw mapUnique(error);
    }
    return this.get(id);
  }

  async remove(id: string): Promise<{ id: string }> {
    const current = await this.findRow(id);
    if (current._count.products) throw inUse(current._count.products);
    try {
      await this.prisma.modifierGroup.delete({
        where: { id },
        select: { id: true },
      });
    } catch (error) {
      // A product linked it in the meantime (product_modifier_groups RESTRICT).
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw inUse();
      }
      throw error;
    }
    return { id };
  }

  private async findRow(id: string): Promise<GroupRow> {
    const shopId = await this.shops.currentShopId();
    const row = await this.prisma.modifierGroup.findFirst({
      where: { id, shopId },
      select: GROUP_SELECT,
    });
    if (!row) throw notFound();
    return row;
  }

  private async assertNameFree(
    shopId: string,
    name: string,
    exceptId?: string,
  ) {
    const clash = await this.prisma.modifierGroup.findFirst({
      where: {
        shopId,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { NOT: { id: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw nameTaken();
  }
}

/**
 * required ⇔ minSelect ≥ 1; minSelect ≤ maxSelect; and guests must be able
 * to reach minSelect with the options that are switched on.
 */
export function assertRules(
  required: boolean,
  minSelect: number,
  maxSelect: number,
  options: { isActive?: boolean }[],
) {
  const active = options.filter((o) => o.isActive !== false).length;
  const problem =
    minSelect > maxSelect
      ? 'minSelect cannot be more than maxSelect.'
      : required && minSelect < 1
        ? 'A required group needs minSelect of at least 1.'
        : !required && minSelect > 0
          ? 'An optional group must have minSelect 0 (or make it required).'
          : minSelect > active
            ? `minSelect is ${minSelect} but only ${active} option(s) are switched on.`
            : null;
  if (problem) {
    throw new BadRequestException({
      code: 'MODIFIER_RULES_INVALID',
      message: problem,
    });
  }
}

const inUse = (count?: number) =>
  new ConflictException({
    code: 'MODIFIER_GROUP_IN_USE',
    message: `${count ? `${count} product(s) still offer` : 'Products still offer'} this group. Remove it from those products first.`,
  });

function mapUnique(error: unknown) {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    return nameTaken();
  }
  return error;
}
