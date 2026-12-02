import { ApiPropertyOptional } from '@nestjs/swagger';
import { CallReason, CallStatus } from '@prisma/client';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';

export class CreateServiceCallDto {
  @ApiPropertyOptional({
    enum: CallReason,
    default: CallReason.HELP,
    description:
      'HELP = come to the table, BILL = the bill please, WATER = water please.',
  })
  @IsOptional()
  @IsEnum(CallReason)
  reason?: CallReason;
}

export class ListServiceCallsQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only this branch.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: CallStatus, default: CallStatus.OPEN })
  @IsOptional()
  @IsEnum(CallStatus)
  status?: CallStatus;
}

export class ServiceCallStreamQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only this branch.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
