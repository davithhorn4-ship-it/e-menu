import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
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

export const TABLE_KINDS = ['TABLE', 'BRANCH'] as const;
export type TableKind = (typeof TABLE_KINDS)[number];

export class TableLayoutDto {
  @ApiProperty({ example: 2, minimum: 0, maximum: 99 })
  @Raw()
  @IsInt()
  @Min(0)
  @Max(99)
  col!: number;

  @ApiProperty({ example: 0, minimum: 0, maximum: 99 })
  @Raw()
  @IsInt()
  @Min(0)
  @Max(99)
  row!: number;
}

export class CreateTableDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiPropertyOptional({
    enum: TABLE_KINDS,
    default: 'TABLE',
    description:
      'TABLE = dine-in table; BRANCH = one QR for the counter / takeaway.',
  })
  @IsOptional()
  @IsIn(TABLE_KINDS)
  kind?: TableKind;

  @ApiProperty({ example: 'T1', maxLength: 40 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  name!: string;

  @ApiPropertyOptional({ example: 'Terrace', maxLength: 40 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(40)
  area?: string;

  @ApiPropertyOptional({ example: 4, minimum: 0, maximum: 100 })
  @IsOptional()
  @Raw()
  @IsInt()
  @Min(0)
  @Max(100)
  seats?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @Raw()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateTableDto {
  @ApiPropertyOptional({ example: 'T1', maxLength: 40 })
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  name?: string;

  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(40)
  area?: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 100 })
  @IsOptional()
  @Raw()
  @IsInt()
  @Min(0)
  @Max(100)
  seats?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Raw()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    type: TableLayoutDto,
    nullable: true,
    description: 'Spot on the table map; null = placed automatically.',
  })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @ValidateNested()
  @Type(() => TableLayoutDto)
  layout?: TableLayoutDto | null;
}

export class ListTablesQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only this branch.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class TableMoveDto extends TableLayoutDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;
}

export class SetLayoutDto {
  @ApiProperty({
    type: [TableMoveDto],
    description: 'Tables moved on the map.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => TableMoveDto)
  moves!: TableMoveDto[];
}
