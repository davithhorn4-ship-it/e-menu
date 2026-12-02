import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnsupportedMediaTypeResponse,
} from '@nestjs/swagger';
import { memoryStorage } from 'multer';

import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import type { AuthRequest } from 'src/common/types/auth-request.type';
import { MAX_PHOTO_BYTES } from 'src/modules/users/user-photo';
import { SetBranchOverrideDto, SetSoldOutDto } from './dto/branch-override.dto';
import {
  CreateProductDto,
  ListProductsQueryDto,
  UpdateProductDto,
} from './dto/product.dto';
import { type BranchActor, ProductsService } from './products.service';

const actorOf = (req: AuthRequest): BranchActor => ({
  userId: req.user!.userId,
  role: req.user!.role,
});

@ApiTags('menu products')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({ description: 'INSUFFICIENT_PERMISSION' })
@ApiConflictResponse({ description: 'SHOP_NOT_SET_UP (run npm run db:seed)' })
@Controller('menu/products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Put(':id/branch-overrides/:branchId')
  @RequirePermissions('product.edit')
  @ApiOperation({
    summary: "Set a product's price, sold out or 'not sold here' at one branch",
    description:
      'Send only what changes. Applies at once (no publish). Managers and staff may only change branches they work in.',
  })
  @ApiOkResponse({ description: 'The saved settings for that branch' })
  @ApiNotFoundResponse({ description: 'PRODUCT_NOT_FOUND, BRANCH_NOT_FOUND' })
  @ApiForbiddenResponse({ description: 'BRANCH_ACCESS_DENIED' })
  async setBranchOverride(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: SetBranchOverrideDto,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.products.setBranchOverride(
        id,
        branchId,
        dto,
        actorOf(req),
      ),
    };
  }

  @Put(':id/branches/:branchId/sold-out')
  @RequirePermissions('product.sold_out')
  @ApiOperation({
    summary: 'Mark a product sold out (or available again) at one branch',
    description:
      'For cashiers during service. Applies at once. Only for branches the person works in.',
  })
  @ApiOkResponse({ description: 'The saved settings for that branch' })
  @ApiNotFoundResponse({ description: 'PRODUCT_NOT_FOUND, BRANCH_NOT_FOUND' })
  @ApiForbiddenResponse({ description: 'BRANCH_ACCESS_DENIED' })
  async setSoldOut(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: SetSoldOutDto,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.products.setBranchOverride(
        id,
        branchId,
        { soldOut: dto.soldOut },
        actorOf(req),
      ),
    };
  }

  @Get()
  @RequirePermissions('product.view')
  @ApiOperation({
    summary: 'List products',
    description:
      'In menu order (category, then position). Deleted products are left out.',
  })
  @ApiOkResponse({ description: 'Products with sizes and option group ids' })
  async list(@Query() query: ListProductsQueryDto) {
    return { success: true, data: await this.products.list(query) };
  }

  @Get(':id')
  @RequirePermissions('product.view')
  @ApiOperation({ summary: 'Get one product' })
  @ApiNotFoundResponse({ description: 'PRODUCT_NOT_FOUND' })
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return { success: true, data: await this.products.get(id) };
  }

  @Post()
  @RequirePermissions('product.create')
  @ApiOperation({ summary: 'Create a product' })
  @ApiCreatedResponse({ description: 'Product created' })
  @ApiBadRequestResponse({
    description:
      'CATEGORY_NOT_FOUND, MODIFIER_GROUP_NOT_FOUND, IMAGE_URL_INVALID, validation error',
  })
  async create(@Body() dto: CreateProductDto) {
    return { success: true, data: await this.products.create(dto) };
  }

  @Patch(':id')
  @RequirePermissions('product.edit')
  @ApiOperation({
    summary: 'Update a product (send only what changes)',
    description:
      'variants and modifierGroupIds replace their whole list. Send a size id to keep that size.',
  })
  @ApiNotFoundResponse({ description: 'PRODUCT_NOT_FOUND' })
  @ApiBadRequestResponse({
    description:
      'CATEGORY_NOT_FOUND, MODIFIER_GROUP_NOT_FOUND, PRODUCT_VARIANT_NOT_FOUND, IMAGE_URL_INVALID',
  })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return { success: true, data: await this.products.update(id, dto) };
  }

  @Delete(':id')
  @RequirePermissions('product.delete')
  @ApiOperation({
    summary: 'Delete a product',
    description:
      'Soft delete: gone from lists, kept for history. To hide it for a while, set isActive to false instead.',
  })
  @ApiNotFoundResponse({ description: 'PRODUCT_NOT_FOUND' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    return { success: true, data: await this.products.remove(id) };
  }

  @Put(':id/image')
  @RequirePermissions('product.edit')
  @UseInterceptors(
    // In memory only: the service checks the bytes before anything is saved.
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 0, parts: 1 },
    }),
  )
  @ApiOperation({
    summary: "Upload a product's picture",
    description:
      'multipart/form-data with one "file" field: JPEG, PNG or WebP, max 2 MB. Sets imageUrl to /uploads/products/<random>.<ext>.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOkResponse({ description: 'The product with its new imageUrl' })
  @ApiBadRequestResponse({ description: 'IMAGE_REQUIRED' })
  @ApiPayloadTooLargeResponse({ description: 'IMAGE_TOO_LARGE (over 2 MB)' })
  @ApiUnsupportedMediaTypeResponse({
    description: 'IMAGE_TYPE_NOT_ALLOWED (not JPEG, PNG or WebP)',
  })
  async uploadImage(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return { success: true, data: await this.products.setImage(id, file) };
  }

  @Delete(':id/image')
  @RequirePermissions('product.edit')
  @ApiOperation({ summary: "Remove a product's picture" })
  async removeImage(@Param('id', ParseUUIDPipe) id: string) {
    return { success: true, data: await this.products.removeImage(id) };
  }
}
