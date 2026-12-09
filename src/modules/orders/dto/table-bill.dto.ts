import { ApiProperty, IntersectionType } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';

import { MAX_BILL_ORDERS } from '../table-bills.service';
import { CashSplitDto } from './payment.dto';

/** The unpaid orders the guests pay together (the staff saw and picked exactly these). */
export class TableBillDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  branchId!: string;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: `1 to ${MAX_BILL_ORDERS} unpaid orders of one table.`,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BILL_ORDERS)
  @IsUUID('all', { each: true })
  orderIds!: string[];
}

/** Cash for these orders, with the dollars and riel that stayed in the drawer (optional). */
export class CashTableBillDto extends IntersectionType(
  TableBillDto,
  CashSplitDto,
) {}
