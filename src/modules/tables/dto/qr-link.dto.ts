import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

import { Trim } from 'src/modules/menu/menu-dto.helpers';

export const QR_LINK_TYPES = ['WIFI', 'MAP', 'FACEBOOK', 'TELEGRAM'] as const;
export type QrLinkKind = (typeof QR_LINK_TYPES)[number];

export class CreateQrLinkDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({ enum: QR_LINK_TYPES })
  @IsIn(QR_LINK_TYPES)
  type!: QrLinkKind;

  @ApiPropertyOptional({ example: 'Guest WiFi', maxLength: 60 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(60)
  label?: string;

  @ApiPropertyOptional({
    description: 'WIFI only (network name).',
    maxLength: 32,
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(32)
  wifiName?: string;

  @ApiPropertyOptional({
    description: 'WIFI only; empty = open network. Printed on the card.',
    maxLength: 63,
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(63)
  wifiPassword?: string;

  @ApiPropertyOptional({
    description:
      'MAP / FACEBOOK: an http(s) link. TELEGRAM: @username or a t.me link.',
    maxLength: 500,
  })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  url?: string;
}

/** Branch and type stay; make a new card to change them. */
export class UpdateQrLinkDto extends PartialType(
  OmitType(CreateQrLinkDto, ['branchId', 'type'] as const),
) {}

export class ListQrLinksQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
