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
import {
  CreateModifierGroupDto,
  UpdateModifierGroupDto,
} from './dto/modifier-group.dto';
import { ModifierGroupsService } from './modifier-groups.service';

@ApiTags('menu option groups')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({ description: 'INSUFFICIENT_PERMISSION' })
@ApiConflictResponse({
  description:
    'SHOP_NOT_SET_UP, MODIFIER_GROUP_NAME_TAKEN, MODIFIER_GROUP_IN_USE',
})
@Controller('menu/modifier-groups')
export class ModifierGroupsController {
  constructor(private readonly groups: ModifierGroupsService) {}

  @Get()
  @RequirePermissions('modifier.view')
  @ApiOperation({
    summary: 'List option groups',
    description:
      'Each group with its options in order and how many products offer it.',
  })
  @ApiOkResponse({ description: 'Option groups' })
  async list() {
    return { success: true, data: await this.groups.list() };
  }

  @Get(':id')
  @RequirePermissions('modifier.view')
  @ApiOperation({ summary: 'Get one option group' })
  @ApiNotFoundResponse({ description: 'MODIFIER_GROUP_NOT_FOUND' })
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return { success: true, data: await this.groups.get(id) };
  }

  @Post()
  @RequirePermissions('modifier.create')
  @ApiOperation({ summary: 'Create an option group with its options' })
  @ApiCreatedResponse({ description: 'Option group created' })
  @ApiBadRequestResponse({ description: 'MODIFIER_RULES_INVALID' })
  async create(@Body() dto: CreateModifierGroupDto) {
    return { success: true, data: await this.groups.create(dto) };
  }

  @Patch(':id')
  @RequirePermissions('modifier.edit')
  @ApiOperation({
    summary: 'Update an option group',
    description:
      'Send only what changes. options replaces the whole list: send an id to keep an option, leave it out for a new one; missing options are deleted.',
  })
  @ApiNotFoundResponse({ description: 'MODIFIER_GROUP_NOT_FOUND' })
  @ApiBadRequestResponse({
    description: 'MODIFIER_RULES_INVALID, MODIFIER_OPTION_NOT_FOUND',
  })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateModifierGroupDto,
  ) {
    return { success: true, data: await this.groups.update(id, dto) };
  }

  @Delete(':id')
  @RequirePermissions('modifier.delete')
  @ApiOperation({
    summary: 'Delete an option group',
    description: 'Refused (409) while products still offer it.',
  })
  @ApiNotFoundResponse({ description: 'MODIFIER_GROUP_NOT_FOUND' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    return { success: true, data: await this.groups.remove(id) };
  }
}
