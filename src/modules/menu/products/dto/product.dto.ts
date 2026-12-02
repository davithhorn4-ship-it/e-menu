import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { EmptyToNull } from 'src/modules/users/dto/empty-to-null';
import { MAX_PRICE, QueryBoolean, Raw, Trim } from '../../menu-dto.helpers';

export class ProductVariantDto {
  @ApiPropertyOptional({
    description:
      'Id of an existing size to keep and update. Leave out for a new one.',
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ example: 'Large', maxLength: 80 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional({ example: 'ធំ', maxLength: 80 })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  nameKm?: string;

  @ApiProperty({
    example: 275,
    description: 'Full price of this size in minor units (cents / riel).',
  })
  @Raw()
  @IsInt()
  @Min(0)
  @Max(MAX_PRICE)
  price!: number;

  @ApiPropertyOptional({ example: true, default: true })
  @Raw()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateProductDto {
  @ApiProperty({ example: '6f1c2b1e-1d2a-4c3b-9a8e-111111111111' })
  @IsUUID()
  categoryId!: string;

  @ApiProperty({ example: 'Iced latte', maxLength: 120 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'ឡាតេទឹកកក', maxLength: 120 })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameKm?: string;

  @ApiPropertyOptional({
    example: 'Espresso, fresh milk and ice',
    maxLength: 1000,
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ example: '', maxLength: 1000 })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  descriptionKm?: string;

  @ApiPropertyOptional({
    example: '',
    nullable: true,
    maxLength: 500,
    description:
      'Empty or null = no picture. A new value must be an http(s) link; the usual way is PUT /menu/products/{id}/image.',
  })
  @EmptyToNull()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string | null;

  @ApiPropertyOptional({
    example: 250,
    default: 0,
    description: 'Price in minor units when the product has no sizes.',
  })
  @Raw()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_PRICE)
  basePrice?: number;

  @ApiPropertyOptional({
    type: [ProductVariantDto],
    description:
      'Sizes with their own price. On update this replaces the list (send an id to keep one).',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ProductVariantDto)
  variants?: ProductVariantDto[];

  @ApiPropertyOptional({
    type: [String],
    example: [],
    description:
      'Option groups offered with this product, in order. Replaces the list on update.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  modifierGroupIds?: string[];

  @ApiPropertyOptional({ example: 'Contains milk', maxLength: 300 })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  allergens?: string;

  @ApiPropertyOptional({
    example: 0,
    description: 'Position inside its category (0 = first). Default: last.',
  })
  @Raw()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  sortOrder?: number;

  @ApiPropertyOptional({
    example: true,
    default: true,
    description: 'Hidden from the guest menu when false.',
  })
  @Raw()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** Every field optional; send only what changes. */
export class UpdateProductDto extends PartialType(CreateProductDto) {}

export class ListProductsQueryDto {
  @ApiPropertyOptional({ description: 'Only this category' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({
    example: 'latte',
    description: 'Matches the English or Khmer name',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @QueryBoolean()
  @IsBoolean()
  isActive?: boolean;
}
