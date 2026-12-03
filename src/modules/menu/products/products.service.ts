import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';

import { LocalFileStorage } from 'src/common/storage/local-file-storage';
import { BranchAccessService } from 'src/modules/branches/branch-access.service';
import { ShopContextService } from 'src/modules/shops/shop-context.service';
import { detectPhotoType, MAX_PHOTO_BYTES } from 'src/modules/users/user-photo';
import { PrismaService } from 'src/prisma/prisma.service';
import { diffChildren } from '../menu-dto.helpers';
import { SetBranchOverrideDto } from './dto/branch-override.dto';
import {
  CreateProductDto,
  ListProductsQueryDto,
  ProductVariantDto,
  UpdateProductDto,
} from './dto/product.dto';

/** The signed-in person changing a branch setting. */
export type BranchActor = { userId: string; role?: Role };

const PRODUCT_SELECT = {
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
  isActive: true,
  createdAt: true,
  updatedAt: true,
  variants: {
    select: { id: true, name: true, nameKm: true, price: true, isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  },
  modifierGroups: {
    select: { groupId: true },
    orderBy: [{ sortOrder: 'asc' }],
  },
  branchOverrides: {
    select: { branchId: true, price: true, soldOut: true, hidden: true },
    where: { branch: { deletedAt: null } },
  },
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof PRODUCT_SELECT }>;

/** Per-branch settings; a branch missing from the map uses the defaults. */
export type BranchOverride = {
  price: number | null;
  soldOut: boolean;
  hidden: boolean;
};

/** A product as JSON: modifierGroupIds and branchOverrides keyed by branch id. */
export type ProductView = Omit<
  ProductRow,
  'modifierGroups' | 'branchOverrides'
> & {
  modifierGroupIds: string[];
  branchOverrides: Record<string, BranchOverride>;
};

const toView = ({
  modifierGroups,
  branchOverrides,
  ...row
}: ProductRow): ProductView => ({
  ...row,
  modifierGroupIds: modifierGroups.map((g) => g.groupId),
  branchOverrides: Object.fromEntries(
    branchOverrides.map(({ branchId, ...o }) => [branchId, o]),
  ),
});

const MAX_LIST = 1000;

const notFound = () =>
  new NotFoundException({
    code: 'PRODUCT_NOT_FOUND',
    message: 'Product not found',
  });

const variantData = (v: ProductVariantDto, index: number) => ({
  name: v.name,
  nameKm: v.nameKm ?? '',
  price: v.price,
  isActive: v.isActive ?? true,
  sortOrder: index,
});

/**
 * Products (dishes, drinks) of the current shop with their sizes and option
 * groups. Every query is scoped by shop and skips deleted products. Delete is
 * a soft delete: published menus and orders keep their own copy.
 */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shops: ShopContextService,
    private readonly storage: LocalFileStorage,
    private readonly branchAccess: BranchAccessService,
  ) {}

  /**
   * Changes one product's settings at one branch (price, sold out, not sold
   * here). Applies at once, no publish needed. Managers and staff may only
   * change the branches they work in. Back to all defaults = the row goes.
   */
  async setBranchOverride(
    productId: string,
    branchId: string,
    patch: SetBranchOverrideDto,
    actor: BranchActor,
  ): Promise<{ branchId: string } & BranchOverride> {
    await this.findRow(productId);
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
    const allowed = await this.branchAccess.branchIdsOf({
      id: actor.userId,
      role: actor.role ?? Role.STAFF,
    });
    if (allowed !== null && !allowed.includes(branchId)) {
      throw new ForbiddenException({
        code: 'BRANCH_ACCESS_DENIED',
        message: 'You do not work in this branch',
      });
    }

    const key = { branchId_productId: { branchId, productId } };
    const current = await this.prisma.branchProductOverride.findUnique({
      where: key,
      select: { price: true, soldOut: true, hidden: true },
    });
    const next: BranchOverride = {
      price: patch.price !== undefined ? patch.price : (current?.price ?? null),
      soldOut: patch.soldOut ?? current?.soldOut ?? false,
      hidden: patch.hidden ?? current?.hidden ?? false,
    };
    if (next.price === null && !next.soldOut && !next.hidden) {
      await this.prisma.branchProductOverride.deleteMany({
        where: { branchId, productId },
      });
    } else {
      await this.prisma.branchProductOverride.upsert({
        where: key,
        create: { branchId, productId, ...next },
        update: next,
        select: { branchId: true },
      });
    }
    return { branchId, ...next };
  }

  async list(query: ListProductsQueryDto = {}): Promise<ProductView[]> {
    const shopId = await this.shops.currentShopId();
    const search = query.search?.trim();
    const rows = await this.prisma.product.findMany({
      where: {
        shopId,
        deletedAt: null,
        ...(query.categoryId ? { categoryId: query.categoryId } : {}),
        ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { nameKm: { contains: search } },
              ],
            }
          : {}),
      },
      select: PRODUCT_SELECT,
      orderBy: [
        { category: { sortOrder: 'asc' } },
        { sortOrder: 'asc' },
        { name: 'asc' },
      ],
      take: MAX_LIST,
    });
    return rows.map(toView);
  }

  async get(id: string): Promise<ProductView> {
    return toView(await this.findRow(id));
  }

  async create(dto: CreateProductDto): Promise<ProductView> {
    const shopId = await this.shops.currentShopId();
    await this.assertCategory(shopId, dto.categoryId);
    const groupIds = dto.modifierGroupIds ?? [];
    await this.assertGroups(shopId, groupIds);
    if (dto.variants?.some((v) => v.id)) {
      throw new BadRequestException({
        code: 'PRODUCT_VARIANT_NOT_FOUND',
        message: 'A new product cannot reuse size ids; leave id out.',
      });
    }
    assertNewImageUrl(dto.imageUrl, null);

    const sortOrder =
      dto.sortOrder ??
      ((
        await this.prisma.product.aggregate({
          where: { shopId, categoryId: dto.categoryId, deletedAt: null },
          _max: { sortOrder: true },
        })
      )._max.sortOrder ?? -1) + 1;

    const row = await this.prisma.product.create({
      data: {
        shopId,
        categoryId: dto.categoryId,
        name: dto.name,
        nameKm: dto.nameKm ?? '',
        description: dto.description ?? '',
        descriptionKm: dto.descriptionKm ?? '',
        imageUrl: dto.imageUrl ?? null,
        basePrice: dto.basePrice ?? 0,
        allergens: dto.allergens ?? '',
        sortOrder,
        isActive: dto.isActive ?? true,
        variants: { create: (dto.variants ?? []).map(variantData) },
        modifierGroups: {
          create: groupIds.map((groupId, index) => ({
            groupId,
            sortOrder: index,
          })),
        },
      },
      select: PRODUCT_SELECT,
    });
    return toView(row);
  }

  async update(id: string, dto: UpdateProductDto): Promise<ProductView> {
    const current = await this.findRow(id);
    const shopId = await this.shops.currentShopId();
    if (dto.categoryId !== undefined && dto.categoryId !== current.categoryId) {
      await this.assertCategory(shopId, dto.categoryId);
    }
    if (dto.modifierGroupIds)
      await this.assertGroups(shopId, dto.modifierGroupIds);
    const imageChanged =
      dto.imageUrl !== undefined && dto.imageUrl !== current.imageUrl;
    if (imageChanged) assertNewImageUrl(dto.imageUrl, current.imageUrl);

    const diff = dto.variants
      ? diffChildren(current.variants, dto.variants)
      : null;
    if (diff?.unknown.length) {
      throw new BadRequestException({
        code: 'PRODUCT_VARIANT_NOT_FOUND',
        message: `These size ids are not on this product: ${diff.unknown.join(', ')}`,
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id },
        data: {
          categoryId: dto.categoryId,
          name: dto.name,
          nameKm: dto.nameKm,
          description: dto.description,
          descriptionKm: dto.descriptionKm,
          ...(imageChanged ? { imageUrl: dto.imageUrl } : {}),
          basePrice: dto.basePrice,
          allergens: dto.allergens,
          sortOrder: dto.sortOrder,
          isActive: dto.isActive,
        },
        select: { id: true },
      });
      if (diff) {
        if (diff.toDelete.length) {
          await tx.productVariant.deleteMany({
            where: { productId: id, id: { in: diff.toDelete } },
          });
        }
        for (const { item, index } of diff.toUpdate) {
          await tx.productVariant.update({
            where: { id: item.id },
            data: variantData(item, index),
            select: { id: true },
          });
        }
        if (diff.toCreate.length) {
          await tx.productVariant.createMany({
            data: diff.toCreate.map(({ item, index }) => ({
              productId: id,
              ...variantData(item, index),
            })),
          });
        }
      }
      if (dto.modifierGroupIds) {
        await tx.productModifierGroup.deleteMany({ where: { productId: id } });
        if (dto.modifierGroupIds.length) {
          await tx.productModifierGroup.createMany({
            data: dto.modifierGroupIds.map((groupId, index) => ({
              productId: id,
              groupId,
              sortOrder: index,
            })),
          });
        }
      }
    });
    if (imageChanged) await this.removeOldImage(current.imageUrl);
    return this.get(id);
  }

  /** Soft delete. Its option-group links go, so those groups can be deleted. */
  async remove(id: string): Promise<{ id: string }> {
    await this.findRow(id);
    await this.prisma.$transaction([
      this.prisma.productModifierGroup.deleteMany({ where: { productId: id } }),
      this.prisma.product.update({
        where: { id },
        data: { deletedAt: new Date(), isActive: false },
        select: { id: true },
      }),
    ]);
    return { id };
  }

  /** Stores an uploaded picture (JPEG, PNG or WebP, max 2 MB); the type comes from the bytes. */
  async setImage(
    id: string,
    file: { buffer?: Buffer } | undefined,
  ): Promise<ProductView> {
    const current = await this.findRow(id);
    const bytes = file?.buffer;
    if (!bytes?.length) {
      throw new BadRequestException({
        code: 'IMAGE_REQUIRED',
        message: 'Send the image as multipart/form-data in the "file" field.',
      });
    }
    if (bytes.length > MAX_PHOTO_BYTES) {
      throw new PayloadTooLargeException({
        code: 'IMAGE_TOO_LARGE',
        message: 'The picture must be 2 MB or smaller.',
      });
    }
    const type = detectPhotoType(bytes);
    if (!type) {
      throw new UnsupportedMediaTypeException({
        code: 'IMAGE_TYPE_NOT_ALLOWED',
        message: 'Upload a JPEG, PNG or WebP image.',
      });
    }
    const url = await this.storage.save('products', bytes, type);
    try {
      await this.prisma.product.update({
        where: { id },
        data: { imageUrl: url },
        select: { id: true },
      });
    } catch (error) {
      await this.storage.remove(url);
      throw error;
    }
    await this.removeOldImage(current.imageUrl);
    return this.get(id);
  }

  async removeImage(id: string): Promise<ProductView> {
    const current = await this.findRow(id);
    await this.prisma.product.update({
      where: { id },
      data: { imageUrl: null },
      select: { id: true },
    });
    await this.removeOldImage(current.imageUrl);
    return this.get(id);
  }

  /**
   * Deletes a replaced picture unless a published menu version still shows
   * it (guests keep seeing that version until the next publish).
   */
  private async removeOldImage(url: string | null): Promise<void> {
    if (!url) return;
    const shopId = await this.shops.currentShopId();
    const used = await this.prisma.$queryRaw<{ found: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM menu_versions
        WHERE shop_id = ${shopId}
          AND jsonb_path_exists(snapshot, '$.products[*] ? (@.imageUrl == $url)', jsonb_build_object('url', ${url}::text))
      ) AS found`;
    if (used[0]?.found) return;
    await this.storage.remove(url);
  }

  private async findRow(id: string): Promise<ProductRow> {
    const shopId = await this.shops.currentShopId();
    const row = await this.prisma.product.findFirst({
      where: { id, shopId, deletedAt: null },
      select: PRODUCT_SELECT,
    });
    if (!row) throw notFound();
    return row;
  }

  private async assertCategory(shopId: string, categoryId: string) {
    const found = await this.prisma.category.findFirst({
      where: { id: categoryId, shopId },
      select: { id: true },
    });
    if (!found) {
      throw new BadRequestException({
        code: 'CATEGORY_NOT_FOUND',
        message: 'categoryId is not a category of this shop',
      });
    }
  }

  private async assertGroups(shopId: string, groupIds: string[]) {
    if (!groupIds.length) return;
    const found = await this.prisma.modifierGroup.findMany({
      where: { shopId, id: { in: groupIds } },
      select: { id: true },
    });
    const known = new Set(found.map((g) => g.id));
    const missing = groupIds.filter((g) => !known.has(g));
    if (missing.length) {
      throw new BadRequestException({
        code: 'MODIFIER_GROUP_NOT_FOUND',
        message: `Unknown option group ids: ${missing.join(', ')}`,
      });
    }
  }
}

/** Keeping the stored picture is always fine; a new value must be an outside http(s) link. */
function assertNewImageUrl(
  value: string | null | undefined,
  current: string | null,
) {
  if (!value || value === current) return;
  if (!/^https?:\/\/\S+$/i.test(value)) {
    throw new BadRequestException({
      code: 'IMAGE_URL_INVALID',
      message:
        'imageUrl must be an http(s) link. To use a file, upload it with PUT /menu/products/{id}/image.',
    });
  }
}
