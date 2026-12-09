import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateStaffShiftDto {
  @ApiProperty({ example: 'Night', maxLength: 40 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  name!: string;

  @ApiProperty({ example: '18:00', description: 'HH:mm, 24-hour' })
  @Matches(HHMM, { message: 'startTime must be HH:mm' })
  startTime!: string;

  @ApiProperty({
    example: '23:00',
    description: 'HH:mm, 24-hour. Before startTime = ends after midnight.',
  })
  @Matches(HHMM, { message: 'endTime must be HH:mm' })
  endTime!: string;
}

export class UpdateStaffShiftDto extends PartialType(CreateStaffShiftDto) {}
