import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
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
import { MenuVersionsService } from './menu-versions.service';

@ApiTags('menu publish')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({ description: 'INSUFFICIENT_PERMISSION' })
@ApiConflictResponse({ description: 'SHOP_NOT_SET_UP (run npm run db:seed)' })
@Controller('menu/publish')
export class MenuPublishController {
  constructor(private readonly versions: MenuVersionsService) {}

  @Get()
  @RequirePermissions('publish.view')
  @ApiOperation({
    summary: 'Check the menu before publishing',
    description:
      'Problems (errors block publishing, warnings do not), the latest version number and whether anything changed since it.',
  })
  @ApiOkResponse({ description: '{ latestVersion, hasChanges, issues }' })
  async status() {
    return { success: true, data: await this.versions.status() };
  }

  @Post()
  @HttpCode(201)
  @RequirePermissions('publish.create')
  @ApiOperation({
    summary: 'Publish the menu as the next version',
    description:
      'Freezes the active categories, products, sizes and option groups. Guests order from the latest version. Per-branch price, sold out and "not sold here" stay live.',
  })
  @ApiCreatedResponse({ description: 'The new version, with its snapshot' })
  @ApiBadRequestResponse({
    description: 'MENU_NOT_READY (details = the problems)',
  })
  @ApiConflictResponse({ description: 'MENU_UNCHANGED, PUBLISH_CONFLICT' })
  async publish(@Req() req: AuthRequest) {
    return {
      success: true,
      data: await this.versions.publish({ userId: req.user!.userId }),
    };
  }
}

@ApiTags('menu publish')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({ description: 'INSUFFICIENT_PERMISSION' })
@ApiConflictResponse({ description: 'SHOP_NOT_SET_UP (run npm run db:seed)' })
@Controller('menu/versions')
export class MenuVersionsController {
  constructor(private readonly versions: MenuVersionsService) {}

  @Get()
  @RequirePermissions('publish.view')
  @ApiOperation({ summary: 'Published versions, newest first (no snapshots)' })
  @ApiOkResponse({ description: 'Version summaries' })
  async list() {
    return { success: true, data: await this.versions.list() };
  }

  @Get('latest')
  @RequirePermissions('publish.view')
  @ApiOperation({
    summary:
      'The live version with its snapshot (data is null before the first publish)',
  })
  @ApiOkResponse({ description: 'The latest version, or null' })
  async latest() {
    return { success: true, data: await this.versions.latest() };
  }

  @Get(':id')
  @RequirePermissions('publish.view')
  @ApiOperation({ summary: 'One version with its snapshot' })
  @ApiOkResponse({ description: 'The version' })
  @ApiNotFoundResponse({ description: 'MENU_VERSION_NOT_FOUND' })
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return { success: true, data: await this.versions.get(id) };
  }
}
