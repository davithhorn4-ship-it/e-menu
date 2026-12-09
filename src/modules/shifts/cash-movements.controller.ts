import {
  Body,
  Controller,
  Delete,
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
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import type { AuthRequest } from 'src/common/types/auth-request.type';
import type { BranchActor } from 'src/modules/branches/branch-access.service';
import { CreateCashMovementDto } from './dto/cash-movement.dto';
import { ShiftsService } from './shifts.service';

const actorOf = (req: AuthRequest): BranchActor => ({
  userId: req.user!.userId,
  role: req.user!.role,
});

@ApiTags('cash movements')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({
  description: 'INSUFFICIENT_PERMISSION, BRANCH_ACCESS_DENIED',
})
@Controller('cash-movements')
export class CashMovementsController {
  constructor(private readonly shifts: ShiftsService) {}

  @Post()
  @RequirePermissions('shift.close')
  @ApiOperation({
    summary: 'Put cash into or take cash out of the drawer',
    description:
      'Recorded in the open shift of the branch. IN adds to the expected cash, OUT takes it away. The open shift (GET /shift-closes/current) lists them.',
  })
  @ApiCreatedResponse({ description: 'The recorded cash in/out' })
  async create(@Body() dto: CreateCashMovementDto, @Req() req: AuthRequest) {
    return {
      success: true,
      data: await this.shifts.addMovement(dto, actorOf(req)),
    };
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('shift.close')
  @ApiOperation({
    summary: 'Remove a cash in/out typed by mistake',
    description: 'Only while its shift is still open.',
  })
  @ApiNoContentResponse({ description: 'Removed' })
  @ApiNotFoundResponse({ description: 'CASH_MOVEMENT_NOT_FOUND' })
  @ApiConflictResponse({ description: 'SHIFT_ALREADY_CLOSED' })
  async remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthRequest,
  ) {
    await this.shifts.removeMovement(id, actorOf(req));
  }
}
