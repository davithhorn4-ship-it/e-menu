import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TicketLanguage } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

import { Raw } from 'src/modules/menu/menu-dto.helpers';

export const PAPER_WIDTHS = [58, 80] as const;
export const MAX_COPIES = 5;

export class UpdatePrintSettingsDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Ignored: the branch in the URL is the one changed.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiProperty({
    enum: PAPER_WIDTHS,
    example: 80,
    description: 'Roll width in mm.',
  })
  @Raw()
  @IsIn(PAPER_WIDTHS)
  paperWidth!: (typeof PAPER_WIDTHS)[number];

  @ApiProperty({
    example: true,
    description: 'Print every new paid order on the printer station.',
  })
  @Raw()
  @IsBoolean()
  autoPrint!: boolean;

  @ApiProperty({
    example: 1,
    minimum: 1,
    maximum: MAX_COPIES,
    description: 'Kitchen tickets per order.',
  })
  @Raw()
  @IsInt()
  @Min(1)
  @Max(MAX_COPIES)
  copies!: number;

  @ApiProperty({
    example: true,
    description: 'Printing the ticket moves the order to Preparing.',
  })
  @Raw()
  @IsBoolean()
  startPreparingOnPrint!: boolean;

  @ApiProperty({ enum: TicketLanguage, example: TicketLanguage.both })
  @IsEnum(TicketLanguage)
  ticketLanguage!: TicketLanguage;
}
