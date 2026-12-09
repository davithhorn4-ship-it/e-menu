import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Sse,
  type MessageEvent,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';

import type { Observable } from 'rxjs';
import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import { toEventStream } from 'src/common/live/live-events';
import type { AuthRequest } from 'src/common/types/auth-request.type';
import type { BranchActor } from 'src/modules/branches/branch-access.service';
import { CheckoutService } from './checkout.service';
import { StaffCheckoutDto } from './dto/checkout.dto';
import {
  ListOrdersQueryDto,
  OrderStreamQueryDto,
} from './dto/list-orders-query.dto';
import {
  KitchenStatusDto,
  KitchenTicketDto,
  RefundDto,
} from './dto/order-action.dto';
import { CollectPaymentDto, DemoPayDto } from './dto/payment.dto';
import { OrdersService } from './orders.service';
import { PaymentsService } from './payments.service';

const actorOf = (req: AuthRequest): BranchActor => ({
  userId: req.user!.userId,
  role: req.user!.role,
});

@ApiTags('orders')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({
  description: 'INSUFFICIENT_PERMISSION, BRANCH_ACCESS_DENIED',
})
@ApiNotFoundResponse({ description: 'ORDER_NOT_FOUND' })
@Controller('orders')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly checkout: CheckoutService,
    private readonly payments: PaymentsService,
  ) {}

  @Get()
  @RequirePermissions('order.view')
  @ApiOperation({
    summary: 'Orders of your branches, newest first',
    description: 'At most 5000 orders; filter by branch and created time.',
  })
  @ApiOkResponse({
    description: 'Orders with items, latest payment and timeline',
  })
  async list(@Query() query: ListOrdersQueryDto, @Req() req: AuthRequest) {
    return { success: true, data: await this.orders.list(query, actorOf(req)) };
  }

  @Post('staff')
  @RequirePermissions('order.take')
  @ApiOperation({
    summary: 'Take an order at the counter or a table (point of sale)',
    description: 'Priced on the server; goes to the kitchen at once, unpaid.',
  })
  @ApiCreatedResponse({ description: 'The new order' })
  @ApiUnprocessableEntityResponse({
    description: 'CHECKOUT_INVALID with error.issues',
  })
  @ApiConflictResponse({ description: 'BRANCH_CLOSED, MENU_NOT_PUBLISHED' })
  async staffOrder(@Body() dto: StaffCheckoutDto, @Req() req: AuthRequest) {
    return {
      success: true,
      data: await this.checkout.staffCheckout(dto, actorOf(req)),
    };
  }

  @Sse('stream')
  @RequirePermissions('order.view')
  @ApiOperation({
    summary: 'Live: an event each time an order changes (Server-Sent Events)',
    description:
      'Events: "ready" when the stream opens, "change" with { branchId } when an order is placed, ' +
      'paid, collected, cleared, refunded or printed, "ping" every 25 s. Reload orders on ready and on change.',
  })
  async stream(
    @Query() query: OrderStreamQueryDto,
    @Req() req: AuthRequest,
  ): Promise<Observable<MessageEvent>> {
    return toEventStream(
      await this.orders.changes(query.branchId, actorOf(req)),
    );
  }

  @Get(':id')
  @RequirePermissions('order.view')
  @ApiOperation({ summary: 'One order' })
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest) {
    return { success: true, data: await this.orders.get(id, actorOf(req)) };
  }

  @Get(':id/payment')
  @RequirePermissions('order.view')
  @ApiOperation({
    summary: 'Has the KHQR been paid? (the counter popup polls this)',
  })
  async payment(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthRequest,
  ) {
    return { success: true, data: await this.payments.check(id, actorOf(req)) };
  }

  @Post(':id/collect')
  @HttpCode(200)
  @RequirePermissions('order.collect')
  @ApiOperation({
    summary: 'Staff took the money for a pay-later order (audited)',
  })
  @ApiConflictResponse({
    description: 'ORDER_NOT_AWAITING_PAYMENT, ORDER_ALREADY_PAID',
  })
  async collect(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CollectPaymentDto,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.payments.collect(id, dto.method, actorOf(req), {
        cashUsd: dto.cashUsd,
        cashKhr: dto.cashKhr,
      }),
    };
  }

  @Post(':id/counter-khqr')
  @HttpCode(200)
  @RequirePermissions('order.collect')
  @ApiOperation({
    summary: 'Show a KHQR for a pay-later order at the counter',
    description:
      'Reuses a KHQR that is still valid. Paid only by the verified callback.',
  })
  async counterKhqr(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.payments.counterKhqr(id, actorOf(req)),
    };
  }

  @Post(':id/demo-pay')
  @HttpCode(200)
  @RequirePermissions('order.collect')
  @ApiOperation({
    summary: 'LOCAL DEMO ONLY: pay the counter KHQR without a bank',
    description: 'Works only with KHQR_DEMO_PAY=true (never in production).',
  })
  async demoPay(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DemoPayDto,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.payments.demoPayForStaff(
        id,
        dto.outcome ?? 'SUCCESS',
        actorOf(req),
      ),
    };
  }

  @Post(':id/counter-khqr/cancel')
  @HttpCode(200)
  @RequirePermissions('order.collect')
  @ApiOperation({
    summary: 'Close the counter KHQR: the order is unpaid again',
  })
  async cancelCounterKhqr(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.payments.cancelCounterKhqr(id, actorOf(req)),
    };
  }

  @Post(':id/clear')
  @HttpCode(200)
  @RequirePermissions('order.clear')
  @ApiOperation({ summary: 'The guests left: close a paid order (audited)' })
  @ApiConflictResponse({
    description: 'ORDER_NOT_CLEARABLE (unpaid or already closed)',
  })
  async clear(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest) {
    return { success: true, data: await this.orders.clear(id, actorOf(req)) };
  }

  @Post(':id/refunds')
  @HttpCode(200)
  @RequirePermissions('order.refund')
  @ApiOperation({
    summary: 'Give money back, up to what is left of the total (audited)',
  })
  @ApiConflictResponse({ description: 'REFUND_NOT_ALLOWED' })
  async refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundDto,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.orders.refund(id, dto, actorOf(req)),
    };
  }

  @Post(':id/kitchen-ticket')
  @HttpCode(200)
  @RequirePermissions('order.kitchen')
  @ApiOperation({
    summary:
      'Claim the kitchen ticket print (first claim wins; force = reprint)',
  })
  @ApiConflictResponse({
    description: 'TICKET_ALREADY_PRINTED, NOT_IN_KITCHEN',
  })
  async ticket(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: KitchenTicketDto,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.orders.claimTicket(id, dto, actorOf(req)),
    };
  }

  @Post(':id/kitchen-status')
  @HttpCode(200)
  @RequirePermissions('order.kitchen')
  @ApiOperation({ summary: 'One kitchen step forward, or cancel (audited)' })
  @ApiConflictResponse({
    description: 'KITCHEN_STEP_NOT_ALLOWED, ORDER_CHANGED',
  })
  async kitchenStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: KitchenStatusDto,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.orders.changeKitchenStatus(id, dto, actorOf(req)),
    };
  }
}
