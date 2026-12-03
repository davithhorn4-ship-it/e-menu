import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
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
} from '@nestjs/swagger';

import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import type { AuthRequest } from 'src/common/types/auth-request.type';
import type { BranchActor } from 'src/modules/branches/branch-access.service';
import {
  CloseShiftDto,
  ListShiftClosesQueryDto,
  ShiftBranchQueryDto,
} from './dto/shift-close.dto';
import { ShiftsService } from './shifts.service';

const actorOf = (req: AuthRequest): BranchActor => ({
  userId: req.user!.userId,
  role: req.user!.role,
});

@ApiTags('shift closes')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({
  description: 'INSUFFICIENT_PERMISSION, BRANCH_ACCESS_DENIED',
})
@ApiConflictResponse({ description: 'SHOP_NOT_SET_UP (run npm run db:seed)' })
@Controller('shift-closes')
export class ShiftsController {
  constructor(private readonly shifts: ShiftsService) {}

  @Get()
  @RequirePermissions('shift.view')
  @ApiOperation({
    summary: 'Shift closes (Z reports) of your branches, newest first',
  })
  @ApiOkResponse({
    description: 'Closes with the ids of the orders they counted',
  })
  async list(@Query() query: ListShiftClosesQueryDto, @Req() req: AuthRequest) {
    return { success: true, data: await this.shifts.list(query, actorOf(req)) };
  }

  @Get('current')
  @RequirePermissions('shift.view')
  @ApiOperation({
    summary:
      'The open shift of a branch: since the last close, with live totals',
  })
  @ApiNotFoundResponse({ description: 'BRANCH_NOT_FOUND' })
  async current(@Query() query: ShiftBranchQueryDto, @Req() req: AuthRequest) {
    return {
      success: true,
      data: await this.shifts.current(query.branchId, actorOf(req)),
    };
  }

  @Post()
  @RequirePermissions('shift.close')
  @ApiOperation({
    summary:
      'Close the shift: send the counted notes, the server adds up every total',
  })
  @ApiCreatedResponse({ description: 'The frozen close (Z report)' })
  @ApiNotFoundResponse({ description: 'BRANCH_NOT_FOUND' })
  async close(@Body() dto: CloseShiftDto, @Req() req: AuthRequest) {
    return { success: true, data: await this.shifts.close(dto, actorOf(req)) };
  }
}
