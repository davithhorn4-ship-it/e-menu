import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import type { AuthRequest } from 'src/common/types/auth-request.type';
import type { BranchActor } from 'src/modules/branches/branch-access.service';
import { CashTableBillDto, TableBillDto } from './dto/table-bill.dto';
import { TableBillsService } from './table-bills.service';

const actorOf = (req: AuthRequest): BranchActor => ({
  userId: req.user!.userId,
  role: req.user!.role,
});

/** One payment for several unpaid orders at a table (the guests pay all as they leave). */
@ApiTags('orders')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({
  description: 'INSUFFICIENT_PERMISSION, BRANCH_ACCESS_DENIED',
})
@ApiNotFoundResponse({ description: 'TABLE_BILL_NOT_FOUND, ORDER_NOT_FOUND' })
@Controller('table-bills')
export class TableBillsController {
  constructor(private readonly bills: TableBillsService) {}

  @Post('khqr')
  @HttpCode(200)
  @RequirePermissions('order.collect')
  @ApiOperation({
    summary: 'One KHQR for several unpaid orders of a table',
    description:
      'Reuses a QR still valid for exactly these orders. The orders turn paid only from the verified bank confirmation.',
  })
  @ApiConflictResponse({ description: 'ORDER_NOT_AWAITING_PAYMENT' })
  async khqr(@Body() dto: TableBillDto, @Req() req: AuthRequest) {
    return {
      success: true,
      data: await this.bills.createKhqr(
        dto.branchId,
        dto.orderIds,
        actorOf(req),
      ),
    };
  }

  @Post('cash')
  @HttpCode(200)
  @RequirePermissions('order.collect')
  @ApiOperation({
    summary: 'Cash for several unpaid orders of a table at once (audited)',
  })
  @ApiConflictResponse({
    description: 'ORDER_NOT_AWAITING_PAYMENT, ORDER_ALREADY_PAID',
  })
  async cash(@Body() dto: CashTableBillDto, @Req() req: AuthRequest) {
    return {
      success: true,
      data: await this.bills.collectCash(
        dto.branchId,
        dto.orderIds,
        actorOf(req),
        { cashUsd: dto.cashUsd, cashKhr: dto.cashKhr },
      ),
    };
  }

  @Get(':id')
  @RequirePermissions('order.collect')
  @ApiOperation({ summary: 'The bill, with expiry applied and Bakong asked' })
  async check(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest) {
    return { success: true, data: await this.bills.check(id, actorOf(req)) };
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('order.collect')
  @ApiOperation({ summary: 'Close the bill QR; the orders stay unpaid' })
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthRequest,
  ) {
    return { success: true, data: await this.bills.cancel(id, actorOf(req)) };
  }

  @Post(':id/demo-pay')
  @HttpCode(200)
  @RequirePermissions('order.collect')
  @ApiOperation({
    summary: 'LOCAL DEMO ONLY: pay the bill QR without a bank',
    description: 'Works only with KHQR_DEMO_PAY=true (never in production).',
  })
  async demoPay(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthRequest,
  ) {
    return { success: true, data: await this.bills.demoPay(id, actorOf(req)) };
  }
}
