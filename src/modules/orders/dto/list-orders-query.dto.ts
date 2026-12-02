import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsOptional, IsUUID } from 'class-validator';

export class ListOrdersQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only this branch.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    example: '2026-11-01T00:00:00.000Z',
    description: 'Orders created at or after this time.',
  })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({
    example: '2026-11-30T23:59:59.999Z',
    description: 'Orders created before this time.',
  })
  @IsOptional()
  @IsISO8601()
  to?: string;
}

export class OrderStreamQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only this branch.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
