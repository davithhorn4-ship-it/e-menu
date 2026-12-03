import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** Trim text before validating (" Main " → "Main"). */
const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Validate the raw JSON value: implicit conversion would turn "false" into true. */
const Raw = () =>
  Transform(
    ({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key],
  );

/** "07:00" … "23:59" (24-hour clock). */
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class OpeningHourDto {
  @ApiProperty({
    example: 1,
    minimum: 0,
    maximum: 6,
    description: '0 = Sunday',
  })
  @Raw()
  @IsInt()
  @Min(0)
  @Max(6)
  day!: number;

  @ApiProperty({ example: '07:00' })
  @IsString()
  @Matches(TIME, { message: 'open must be HH:MM (24-hour)' })
  open!: string;

  @ApiProperty({
    example: '21:00',
    description: 'Earlier than open = closes after midnight.',
  })
  @IsString()
  @Matches(TIME, { message: 'close must be HH:MM (24-hour)' })
  close!: string;

  @ApiProperty({ example: false })
  @Raw()
  @IsBoolean()
  closed!: boolean;
}

export class CreateBranchDto {
  @ApiProperty({ example: 'Main Branch', maxLength: 120 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'សាខាកណ្តាល', maxLength: 120 })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nameKm?: string;

  @ApiPropertyOptional({
    example: 'St. 51, Daun Penh, Phnom Penh',
    maxLength: 300,
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @ApiPropertyOptional({ example: '012 345 678', maxLength: 30 })
  @Trim()
  @IsOptional()
  @IsString()
  @Matches(/^[0-9+()\-\s]*$/, {
    message: 'phone may contain digits, spaces, +, - and brackets only',
  })
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional({
    type: [OpeningHourDto],
    description:
      'One entry per weekday (7 entries, days 0-6). Default: every day 07:00-21:00.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(7)
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => OpeningHourDto)
  openingHours?: OpeningHourDto[];

  @ApiPropertyOptional({ example: true, default: true })
  @Raw()
  @IsOptional()
  @IsBoolean()
  dineIn?: boolean;

  @ApiPropertyOptional({ example: true, default: true })
  @Raw()
  @IsOptional()
  @IsBoolean()
  takeaway?: boolean;

  @ApiPropertyOptional({ example: false, default: false })
  @Raw()
  @IsOptional()
  @IsBoolean()
  pickup?: boolean;

  @ApiPropertyOptional({
    example: 15,
    minimum: 1,
    maximum: 600,
    default: 15,
    description: 'Target minutes from Preparing to Ready.',
  })
  @Raw()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(600)
  prepTargetMinutes?: number;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    minimum: 0,
    maximum: 100,
    description: 'null = use the shop default.',
  })
  @Raw()
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  taxPercent?: number | null;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    minimum: 0,
    maximum: 100,
    description: 'null = use the shop default.',
  })
  @Raw()
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  servicePercent?: number | null;

  @ApiPropertyOptional({
    example: 'A',
    maxLength: 4,
    description:
      'Order numbers look like "A-0042". 1-4 capital letters or digits, unique in the shop. Default: the next free letter.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9]{1,4}$/, {
    message: 'orderPrefix must be 1-4 capital letters or digits',
  })
  orderPrefix?: string;

  @ApiPropertyOptional({ example: true, default: true })
  @Raw()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** Every field optional; send only what changes. */
export class UpdateBranchDto extends PartialType(CreateBranchDto) {}

export class ListBranchesQueryDto {
  @ApiPropertyOptional({
    example: 'main',
    description: 'Matches the English or Khmer name, or the address',
  })
  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
    const raw = obj[key];
    return raw === 'true' ? true : raw === 'false' ? false : raw;
  })
  @IsBoolean()
  isActive?: boolean;
}
