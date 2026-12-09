import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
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
} from '@nestjs/swagger';

import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import type { AuthRequest } from 'src/common/types/auth-request.type';
import type { BranchActor } from 'src/modules/branches/branch-access.service';
import { ShiftStartDto, UpdateShiftStartDto } from './dto/shift-start.dto';
import { ShiftsService } from './shifts.service';

const actorOf = (req: AuthRequest): BranchActor => ({
  userId: req.user!.userId,
  role: req.user!.role,
});

@ApiTags('shift starts')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({
  description: 'INSUFFICIENT_PERMISSION, BRANCH_ACCESS_DENIED',
})
@Controller('shift-starts')
export class ShiftStartsController {
  constructor(private readonly shifts: ShiftsService) {}

  @Post()
  @RequirePermissions('shift.view')
  @ApiCreatedResponse({
    description: 'Opening cash recorded for this staff shift',
  })
  async start(@Body() dto: ShiftStartDto, @Req() req: AuthRequest) {
    return { success: true, data: await this.shifts.start(dto, actorOf(req)) };
  }

  @Patch(':id')
  @RequirePermissions('shift.close')
  @ApiOperation({ summary: 'Correct the opening cash of the open shift' })
  @ApiOkResponse({ description: 'Opening cash updated' })
  @ApiNotFoundResponse({ description: 'SHIFT_START_NOT_FOUND' })
  @ApiConflictResponse({ description: 'SHIFT_ALREADY_CLOSED' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateShiftStartDto,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.shifts.updateStart(id, dto, actorOf(req)),
    };
  }
}
