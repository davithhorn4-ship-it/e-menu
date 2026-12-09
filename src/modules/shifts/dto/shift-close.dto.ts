import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

import { Raw, Trim } from 'src/modules/menu/menu-dto.helpers';

/** Biggest amount accepted, in minor units (100 million dollars in cents). */
const MAX_AMOUNT = 10_000_000_000;

/** Staff send only what they counted; the server works out every total. */
export class CloseShiftDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({
    example: 2000,
    description:
      'Cash in the drawer at the start of the shift, minor units of the shop currency.',
  })
  @Raw()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  openingCash!: number;

  @ApiProperty({
    example: { USD: { '20': 3, '5': 1 }, KHR: { '10000': 4 } },
    description:
      'How many of each note per currency. Unknown notes are ignored.',
  })
  @IsObject()
  cashCount!: Record<string, unknown>;

  @ApiPropertyOptional({
    example: 12550,
    description:
      'Dollars in the drawer typed as one amount, in cents. When countedUsd or countedKhr is sent, these totals are used instead of the note counts.',
  })
  @IsOptional()
  @Raw()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  countedUsd?: number;

  @ApiPropertyOptional({
    example: 84000,
    description: 'Riel in the drawer typed as one amount. See countedUsd.',
  })
  @IsOptional()
  @Raw()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  countedKhr?: number;

  @ApiPropertyOptional({
    nullable: true,
    example: 1250,
    description:
      'KHQR money staff saw in the bank app for the shift; null = not checked.',
  })
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @Raw()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  bankReported?: number | null;

  @ApiPropertyOptional({
    maxLength: 300,
    example: 'Short $1: change given twice',
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class ShiftBranchQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;
}

export class ListShiftClosesQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only this branch.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ description: 'Closed at or after this time.' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ description: 'Closed at or before this time.' })
  @IsOptional()
  @IsISO8601()
  to?: string;
}
