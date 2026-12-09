import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

import { Raw } from 'src/modules/menu/menu-dto.helpers';

const MAX_AMOUNT = 10_000_000_000;

/** Correct the opening cash of the shift that is still open. */
export class UpdateShiftStartDto {
  @ApiProperty({
    example: 2500,
    description: 'Opening cash in minor units of the shop currency.',
  })
  @Raw()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  openingCash!: number;
}

/** Cashier's opening drawer float, in minor units of the shop currency. */
export class ShiftStartDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({
    example: 2500,
    description: 'Opening cash in minor units of the shop currency.',
  })
  @Raw()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  openingCash!: number;
}
