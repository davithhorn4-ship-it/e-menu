import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import {
  CreateStaffShiftDto,
  UpdateStaffShiftDto,
} from './dto/staff-shift.dto';
import { StaffShiftsService } from './staff-shifts.service';

@ApiTags('staff-shifts')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@Controller('staff-shifts')
export class StaffShiftsController {
  constructor(private readonly shifts: StaffShiftsService) {}

  @Get()
  @RequirePermissions('user.view')
  @ApiOperation({
    summary: 'Work shifts staff can be put on, with staff counts',
  })
  @ApiOkResponse({ description: 'Work shifts, earliest start first' })
  async list() {
    return { success: true, data: await this.shifts.list() };
  }

  @Post()
  @RequirePermissions('user.edit')
  @ApiOperation({ summary: 'Add a work shift (name and hours)' })
  @ApiCreatedResponse({ description: 'The new work shift' })
  @ApiConflictResponse({ description: 'STAFF_SHIFT_NAME_TAKEN' })
  async create(@Body() dto: CreateStaffShiftDto) {
    return { success: true, data: await this.shifts.create(dto) };
  }

  @Patch(':id')
  @RequirePermissions('user.edit')
  @ApiOperation({ summary: 'Rename a work shift or change its hours' })
  @ApiNotFoundResponse({ description: 'STAFF_SHIFT_NOT_FOUND' })
  @ApiConflictResponse({ description: 'STAFF_SHIFT_NAME_TAKEN' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStaffShiftDto,
  ) {
    return { success: true, data: await this.shifts.update(id, dto) };
  }

  @Delete(':id')
  @RequirePermissions('user.edit')
  @ApiOperation({ summary: 'Delete a work shift nobody is on' })
  @ApiNotFoundResponse({ description: 'STAFF_SHIFT_NOT_FOUND' })
  @ApiConflictResponse({ description: 'STAFF_SHIFT_IN_USE (error.staffCount)' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.shifts.remove(id);
    return { success: true, data: null };
  }
}
