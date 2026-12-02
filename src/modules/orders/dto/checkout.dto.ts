import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PayMode, ServiceType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { Raw, Trim } from 'src/modules/menu/menu-dto.helpers';
import { MAX_LINES, MAX_QUANTITY } from '../pricing';

/** One cart line: choices only. Prices are worked out on the server. */
export class CartLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'The size; null when the product has none.',
  })
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsUUID()
  variantId!: string | null;

  @ApiProperty({ type: [String], description: 'Picked option ids.' })
  @IsArray()
  @ArrayMaxSize(30)
  @IsUUID('all', { each: true })
  optionIds!: string[];

  @ApiProperty({ example: 1, minimum: 1, maximum: MAX_QUANTITY })
  @Raw()
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity!: number;

  @ApiPropertyOptional({ maxLength: 200, example: 'No onions' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  note?: string;
}

class CheckoutBaseDto {
  @ApiProperty({ type: [CartLineDto] })
  @IsArray()
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => CartLineDto)
  lines!: CartLineDto[];

  @ApiProperty({ enum: ServiceType })
  @IsEnum(ServiceType)
  serviceType!: ServiceType;

  @ApiPropertyOptional({
    maxLength: 60,
    description: 'So staff can call the guest.',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(60)
  customerName?: string;
}

/** The guest app's checkout. The table comes from the QR token. */
export class PublicCheckoutDto extends CheckoutBaseDto {
  @ApiProperty({ description: 'The QR token of the table (or counter).' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  token!: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(300)
  note?: string;

  @ApiPropertyOptional({
    enum: PayMode,
    default: PayMode.NOW,
    description:
      'NOW = KHQR first, kitchen after payment. LATER = kitchen now, pay at the counter.',
  })
  @IsOptional()
  @IsEnum(PayMode)
  payMode?: PayMode;
}

/** Staff point of sale: always pay later (cash or KHQR at the counter). */
export class StaffCheckoutDto extends CheckoutBaseDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'null = counter / takeaway.',
  })
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsUUID()
  tableId?: string | null;
}
