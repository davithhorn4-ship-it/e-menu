import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { Public } from 'src/common/decorators/public.decorator';
import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import { SkipCsrf } from 'src/common/decorators/skip-csrf.decorator';
import type { AuthRequest } from 'src/common/types/auth-request.type';
import { ListCallbacksQueryDto, ProviderEventDto } from './dto/payment.dto';
import { PaymentsService } from './payments.service';

@ApiTags('payments')
@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** The payment provider calls this; it signs every event with the shared secret. */
  @Public()
  @SkipCsrf()
  @Post('webhooks/khqr')
  @HttpCode(200)
  @ApiOperation({
    summary: 'KHQR payment callback (signed)',
    description:
      'x-khqr-signature = hex HMAC-SHA256(KHQR_WEBHOOK_SECRET, "eventId|reference|amount|currency|status"). ' +
      'Matched by reference and amount; the same event is processed once.',
  })
  @ApiHeader({ name: 'x-khqr-signature', required: true })
  @ApiOkResponse({
    description: '{ result: PROCESSED | DUPLICATE | REJECTED }',
  })
  @ApiUnauthorizedResponse({ description: 'BAD_SIGNATURE' })
  @ApiServiceUnavailableResponse({ description: 'KHQR_WEBHOOK_OFF' })
  async webhook(
    @Body() dto: ProviderEventDto,
    @Headers('x-khqr-signature') signature?: string,
  ) {
    return {
      success: true,
      data: { result: await this.payments.handleWebhook(dto, signature) },
    };
  }

  @Get('payments/callbacks')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('accessToken')
  @RequirePermissions('order.view')
  @ApiOperation({
    summary: 'KHQR callbacks received for your branches, newest first',
  })
  async callbacks(
    @Query() query: ListCallbacksQueryDto,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.payments.listCallbacks(query.branchId, {
        userId: req.user!.userId,
        role: req.user!.role,
      }),
    };
  }
}
