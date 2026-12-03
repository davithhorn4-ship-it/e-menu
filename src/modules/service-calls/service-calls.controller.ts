import {
  Body,
  Controller,
  Delete,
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
import { Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { CallReason } from '@prisma/client';
import type { Observable } from 'rxjs';
import { toEventStream } from 'src/common/live/live-events';

import { Public } from 'src/common/decorators/public.decorator';
import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import type { AuthRequest } from 'src/common/types/auth-request.type';
import type { BranchActor } from 'src/modules/branches/branch-access.service';
import {
  CreateServiceCallDto,
  ListServiceCallsQueryDto,
  ServiceCallStreamQueryDto,
} from './dto/service-call.dto';

import { ServiceCallsService } from './service-calls.service';

const actorOf = (req: AuthRequest): BranchActor => ({
  userId: req.user!.userId,
  role: req.user!.role,
});

@ApiTags('service calls')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({
  description: 'INSUFFICIENT_PERMISSION, BRANCH_ACCESS_DENIED',
})
@Controller('service-calls')
export class ServiceCallsController {
  constructor(private readonly calls: ServiceCallsService) {}

  @Get()
  @RequirePermissions('service_call.view')
  @ApiOperation({
    summary: 'Staff calls of your branches (open by default, oldest first)',
    description: 'The dashboard polls this every few seconds.',
  })
  @ApiOkResponse({ description: 'Calls' })
  async list(
    @Query() query: ListServiceCallsQueryDto,
    @Req() req: AuthRequest,
  ) {
    return { success: true, data: await this.calls.list(query, actorOf(req)) };
  }

  @Sse('stream')
  @RequirePermissions('service_call.view')
  @ApiOperation({
    summary:
      'Live: an event each time a staff call changes (Server-Sent Events)',
    description:
      'Events: "ready" when the stream opens, "change" with { branchId } when a call is made, ' +
      'changed, cancelled or handled, "ping" every 25 s. Load the list on ready and on change.',
  })
  async stream(
    @Query() query: ServiceCallStreamQueryDto,
    @Req() req: AuthRequest,
  ): Promise<Observable<MessageEvent>> {
    return toEventStream(
      await this.calls.changes(query.branchId, actorOf(req)),
    );
  }

  @Post(':id/done')
  @HttpCode(200)
  @RequirePermissions('service_call.handle')
  @ApiOperation({ summary: 'Went to the table: mark the call done' })
  @ApiNotFoundResponse({ description: 'SERVICE_CALL_NOT_FOUND' })
  async done(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest) {
    return { success: true, data: await this.calls.markDone(id, actorOf(req)) };
  }
}

/** The guest app: no sign-in, the QR token says which table is calling. */
@ApiTags('public (guest app)')
@Controller('public/tables/:token/call')
export class PublicServiceCallsController {
  constructor(private readonly calls: ServiceCallsService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Call staff to this table',
    description:
      'An open call for the table is reused (only its reason changes).',
  })
  @ApiOkResponse({ description: 'The open call' })
  @ApiNotFoundResponse({ description: 'QR_INVALID' })
  @ApiTooManyRequestsResponse({ description: 'CALL_COOLDOWN' })
  async call(@Param('token') token: string, @Body() dto: CreateServiceCallDto) {
    return {
      success: true,
      data: await this.calls.callFromTable(
        token,
        dto.reason ?? CallReason.HELP,
      ),
    };
  }

  @Public()
  @Get()
  @ApiOperation({ summary: "The table's open call, or null" })
  @ApiNotFoundResponse({ description: 'QR_INVALID' })
  async open(@Param('token') token: string) {
    return { success: true, data: await this.calls.openCallForToken(token) };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Delete()
  @ApiOperation({
    summary: 'Cancel the open call (the guest changed their mind)',
  })
  @ApiNotFoundResponse({ description: 'QR_INVALID' })
  async cancel(@Param('token') token: string) {
    return { success: true, data: await this.calls.cancelFromTable(token) };
  }
}
