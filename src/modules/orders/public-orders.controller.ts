import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';

import { Public } from 'src/common/decorators/public.decorator';
import { CheckoutService, hashViewToken } from './checkout.service';
import { PublicCheckoutDto } from './dto/checkout.dto';
import { DemoPayDto } from './dto/payment.dto';
import { orderNotFound } from './order-view';
import { PaymentsService } from './payments.service';

/** The guest's tracking token: random, URL-safe (never an id). */
const VIEW_TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

/**
 * The guest app: no sign-in. The QR token says which table orders; the
 * tracking token (returned once at checkout) lets the guest follow and pay
 * their own order. Only a hash of it is stored.
 */
@ApiTags('public (guest app)')
@Controller('public/orders')
export class PublicOrdersController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly payments: PaymentsService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post()
  @ApiOperation({
    summary: 'Place an order from a table QR',
    description:
      'Send choices only; the server prices them. Returns { order, viewToken }.',
  })
  @ApiCreatedResponse({
    description: 'The order and the tracking token (shown once)',
  })
  @ApiNotFoundResponse({ description: 'QR_INVALID' })
  @ApiUnprocessableEntityResponse({
    description: 'CHECKOUT_INVALID with error.issues',
  })
  async place(@Body() dto: PublicCheckoutDto) {
    return { success: true, data: await this.checkout.guestCheckout(dto) };
  }

  @Public()
  @Get(':viewToken')
  @ApiOperation({
    summary: "The guest's order (a KHQR past its time shows as expired)",
  })
  @ApiOkResponse({ description: 'The order' })
  @ApiNotFoundResponse({ description: 'ORDER_NOT_FOUND' })
  async get(@Param('viewToken') viewToken: string) {
    return {
      success: true,
      data: await this.payments.guestOrder(this.hashOf(viewToken)),
    };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':viewToken/payment')
  @HttpCode(200)
  @ApiOperation({ summary: 'A new KHQR after a failed or expired payment' })
  @ApiNotFoundResponse({ description: 'ORDER_NOT_FOUND' })
  async retry(@Param('viewToken') viewToken: string) {
    return {
      success: true,
      data: await this.payments.retryForGuest(this.hashOf(viewToken)),
    };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':viewToken/pay-now')
  @HttpCode(200)
  @ApiOperation({ summary: 'A pay-later guest pays by KHQR from the phone' })
  @ApiNotFoundResponse({ description: 'ORDER_NOT_FOUND' })
  async payNow(@Param('viewToken') viewToken: string) {
    return {
      success: true,
      data: await this.payments.payNowForGuest(this.hashOf(viewToken)),
    };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':viewToken/demo-pay')
  @HttpCode(200)
  @ApiOperation({
    summary: 'LOCAL DEMO ONLY: pay the current KHQR without a bank',
    description: 'Works only with KHQR_DEMO_PAY=true (never in production).',
  })
  @ApiServiceUnavailableResponse({ description: 'DEMO_PAY_OFF' })
  async demoPay(
    @Param('viewToken') viewToken: string,
    @Body() dto: DemoPayDto,
  ) {
    return {
      success: true,
      data: await this.payments.demoPayForGuest(
        this.hashOf(viewToken),
        dto.outcome ?? 'SUCCESS',
      ),
    };
  }

  /** A malformed token answers like an unknown one. */
  private hashOf(viewToken: string): string {
    if (!VIEW_TOKEN.test(viewToken)) throw orderNotFound();
    return hashViewToken(viewToken);
  }
}
