import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

import { Raw } from 'src/modules/menu/menu-dto.helpers';

/** A payment provider callback (signed with KHQR_WEBHOOK_SECRET). */
export class ProviderEventDto {
  @ApiProperty({
    example: 'evt_8f2c1a',
    description: "The provider's own event id.",
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  eventId!: string;

  @ApiProperty({
    example: 'ORDMB2K3LA1F0E9',
    description: 'Merchant reference of the payment.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  reference!: string;

  @ApiProperty({
    example: 1250,
    description: 'Minor units (US cents or riel).',
  })
  @Raw()
  @IsInt()
  @Min(0)
  amount!: number;

  @ApiProperty({ enum: ['USD', 'KHR'] })
  @IsIn(['USD', 'KHR'])
  currency!: 'USD' | 'KHR';

  @ApiProperty({ enum: ['SUCCESS', 'FAILED'] })
  @IsIn(['SUCCESS', 'FAILED'])
  status!: 'SUCCESS' | 'FAILED';
}

export class CollectPaymentDto {
  @ApiProperty({
    enum: PaymentMethod,
    description: 'CASH at the counter, or KHQR paid on the counter terminal.',
  })
  @IsIn(Object.values(PaymentMethod))
  method!: PaymentMethod;
}

export class DemoPayDto {
  @ApiPropertyOptional({
    enum: ['SUCCESS', 'FAILED', 'DUPLICATE'],
    default: 'SUCCESS',
    description:
      'DUPLICATE sends the same bank event again (must change nothing).',
  })
  @IsOptional()
  @IsIn(['SUCCESS', 'FAILED', 'DUPLICATE'])
  outcome?: 'SUCCESS' | 'FAILED' | 'DUPLICATE';
}

export class ListCallbacksQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only this branch.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
