import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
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
import { BranchesService } from './branches.service';
import {
  CreateBranchDto,
  ListBranchesQueryDto,
  UpdateBranchDto,
} from './dto/branch.dto';

@ApiTags('branches')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({ description: 'INSUFFICIENT_PERMISSION' })
@ApiConflictResponse({
  description:
    'SHOP_NOT_SET_UP (run npm run db:seed), BRANCH_NAME_TAKEN, BRANCH_PREFIX_TAKEN',
})
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get()
  @RequirePermissions('branch.view')
  @ApiOperation({
    summary: 'List branches',
    description:
      'Branches of the shop (deleted ones are left out), oldest first.',
  })
  @ApiOkResponse({ description: 'Branches' })
  async list(@Query() query: ListBranchesQueryDto) {
    return { success: true, data: await this.branches.list(query) };
  }

  @Get(':id')
  @RequirePermissions('branch.view')
  @ApiOperation({ summary: 'Get one branch' })
  @ApiNotFoundResponse({ description: 'BRANCH_NOT_FOUND' })
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return { success: true, data: await this.branches.get(id) };
  }

  @Post()
  @RequirePermissions('branch.create')
  @ApiOperation({ summary: 'Create a branch' })
  @ApiCreatedResponse({ description: 'Branch created' })
  @ApiBadRequestResponse({
    description: 'Validation error, OPENING_HOURS_INVALID',
  })
  async create(@Body() dto: CreateBranchDto) {
    return { success: true, data: await this.branches.create(dto) };
  }

  @Patch(':id')
  @RequirePermissions('branch.edit')
  @ApiOperation({ summary: 'Update a branch (send only what changes)' })
  @ApiNotFoundResponse({ description: 'BRANCH_NOT_FOUND' })
  @ApiBadRequestResponse({
    description: 'Validation error, OPENING_HOURS_INVALID',
  })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBranchDto,
  ) {
    return { success: true, data: await this.branches.update(id, dto) };
  }

  @Delete(':id')
  @RequirePermissions('branch.delete')
  @ApiOperation({
    summary: 'Delete a branch',
    description:
      'Soft delete: the branch disappears from lists but stays in the database for orders and reports. To close it for a while, set isActive to false instead.',
  })
  @ApiNotFoundResponse({ description: 'BRANCH_NOT_FOUND' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.branches.remove(id, req.user!.userId),
    };
  }
}
