import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';

import { MAX_PRICE, Raw } from '../../menu-dto.helpers';

/** Send only what changes. */
export class SetBranchOverrideDto {
  @ApiPropertyOptional({
    example: 300,
    nullable: true,
    description:
      'Price at this branch in minor units; null = the product price. Ignored when the product has sizes.',
  })
  @Raw()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_PRICE)
  price?: number | null;

  @ApiPropertyOptional({ example: false, description: 'Out of stock for now.' })
  @Raw()
  @IsOptional()
  @IsBoolean()
  soldOut?: boolean;

  @ApiPropertyOptional({
    example: false,
    description: 'Not sold at this branch at all.',
  })
  @Raw()
  @IsOptional()
  @IsBoolean()
  hidden?: boolean;
}

export class SetSoldOutDto {
  @ApiProperty({ example: true })
  @Raw()
  @IsBoolean()
  soldOut!: boolean;
}
