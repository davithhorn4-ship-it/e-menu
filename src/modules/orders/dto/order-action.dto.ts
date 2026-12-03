import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { KitchenStatus } from '@prisma/client';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { MAX_PRICE, Raw, Trim } from 'src/modules/menu/menu-dto.helpers';

export class RefundDto {
  @ApiProperty({
    example: 250,
    description: 'Minor units; at most what is left of the order total.',
  })
  @Raw()
  @IsInt()
  @Min(1)
  @Max(MAX_PRICE)
  amount!: number;

  @ApiProperty({ example: 'Item not available', maxLength: 200 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  reason!: string;
}

export class KitchenTicketDto {
  @ApiPropertyOptional({
    default: false,
    description: 'Print again although it was printed before.',
  })
  @IsOptional()
  @Raw()
  @IsBoolean()
  force?: boolean;

  @ApiPropertyOptional({
    default: false,
    description: 'A first print moves the order to Preparing.',
  })
  @IsOptional()
  @Raw()
  @IsBoolean()
  startPreparing?: boolean;
}

/** Steps a person may move an order to (NOT_RELEASED is set by payments only). */
const KITCHEN_TARGETS = [
  KitchenStatus.PREPARING,
  KitchenStatus.READY,
  KitchenStatus.SERVED,
  KitchenStatus.CANCELLED,
] as const;

export class KitchenStatusDto {
  @ApiProperty({ enum: KITCHEN_TARGETS })
  @IsIn(KITCHEN_TARGETS)
  status!: (typeof KITCHEN_TARGETS)[number];

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(300)
  note?: string;
}
