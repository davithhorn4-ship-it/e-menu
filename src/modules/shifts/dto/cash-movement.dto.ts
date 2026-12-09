import { ApiProperty } from '@nestjs/swagger';
import { CashMovementKind } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { Raw, Trim } from 'src/modules/menu/menu-dto.helpers';

const MAX_AMOUNT = 10_000_000_000;

/** Cash put into (IN) or taken out of (OUT) the branch's drawer during the open shift. */
export class CreateCashMovementDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({
    enum: CashMovementKind,
    example: CashMovementKind.OUT,
    description: 'IN = money put into the drawer, OUT = money taken out.',
  })
  @IsEnum(CashMovementKind)
  kind!: CashMovementKind;

  @ApiProperty({
    example: 500,
    description: 'Minor units of the shop currency (cents or riel).',
  })
  @Raw()
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT)
  amount!: number;

  @ApiProperty({ example: 'Bought ice', maxLength: 200 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  reason!: string;
}
