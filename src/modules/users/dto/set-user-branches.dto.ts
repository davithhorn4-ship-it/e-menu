import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';

export class SetUserBranchesDto {
  @ApiProperty({
    type: [String],
    example: ['6f1c2b1e-1d2a-4c3b-9a8e-111111111111'],
    description:
      'Every branch this manager or staff member works in. Replaces the current list; [] = no branch.',
  })
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  branchIds!: string[];
}
