import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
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

import { MAX_PRICE, Raw, Trim } from '../../menu-dto.helpers';

export class ModifierOptionDto {
  @ApiPropertyOptional({
    description:
      'Id of an existing option to keep and update. Leave out for a new option.',
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ example: 'Less sugar', maxLength: 80 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional({ example: 'ស្ករតិច', maxLength: 80 })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  nameKm?: string;

  @ApiPropertyOptional({
    example: 0,
    default: 0,
    description:
      'Added to the item price, in minor units (cents / riel). 0 = free.',
  })
  @Raw()
  @IsOptional()
  @IsInt()
  @Min(-1_000_000)
  @Max(MAX_PRICE)
  priceDelta?: number;

  @ApiPropertyOptional({ example: true, default: true })
  @Raw()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateModifierGroupDto {
  @ApiProperty({ example: 'Sugar level', maxLength: 80 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional({ example: 'កម្រិតស្ករ', maxLength: 80 })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  nameKm?: string;

  @ApiProperty({
    example: true,
    description: 'Guests must pick at least minSelect (≥ 1) options.',
  })
  @Raw()
  @IsBoolean()
  required!: boolean;

  @ApiProperty({ example: 1, minimum: 0, maximum: 50 })
  @Raw()
  @IsInt()
  @Min(0)
  @Max(50)
  minSelect!: number;

  @ApiProperty({ example: 1, minimum: 1, maximum: 50 })
  @Raw()
  @IsInt()
  @Min(1)
  @Max(50)
  maxSelect!: number;

  @ApiProperty({
    type: [ModifierOptionDto],
    description:
      'The choices, in order. On update this replaces the list: keep an option by sending its id.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ModifierOptionDto)
  options!: ModifierOptionDto[];
}

/** Every field optional; send only what changes (options = the whole new list). */
export class UpdateModifierGroupDto extends PartialType(
  CreateModifierGroupDto,
) {}
