import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import type { AuthRequest } from 'src/common/types/auth-request.type';
import type { BranchActor } from 'src/modules/branches/branch-access.service';
import { UpdatePrintSettingsDto } from './dto/print-settings.dto';
import { PrintSettingsService } from './print-settings.service';

const actorOf = (req: AuthRequest): BranchActor => ({
  userId: req.user!.userId,
  role: req.user!.role,
});

@ApiTags('printing')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({
  description: 'INSUFFICIENT_PERMISSION, BRANCH_ACCESS_DENIED',
})
@ApiNotFoundResponse({ description: 'BRANCH_NOT_FOUND' })
@Controller('branches/:branchId/print-settings')
export class PrintSettingsController {
  constructor(private readonly settings: PrintSettingsService) {}

  @Get()
  @RequirePermissions('print.view')
  @ApiOperation({
    summary: 'Printer settings of a branch (defaults until saved)',
  })
  @ApiOkResponse({
    description: 'Paper width, auto print, copies, ticket language',
  })
  async get(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.settings.get(branchId, actorOf(req)),
    };
  }

  @Put()
  @RequirePermissions('print.edit')
  @ApiOperation({ summary: 'Save the printer settings of a branch' })
  @ApiOkResponse({ description: 'The saved settings' })
  async update(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: UpdatePrintSettingsDto,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.settings.update(branchId, dto, actorOf(req)),
    };
  }
}
