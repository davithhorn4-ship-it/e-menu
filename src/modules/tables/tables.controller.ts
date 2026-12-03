import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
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

import { Public } from 'src/common/decorators/public.decorator';
import { RequirePermissions } from 'src/common/decorators/require-permissions.decorator';
import type { AuthRequest } from 'src/common/types/auth-request.type';
import {
  CreateQrLinkDto,
  ListQrLinksQueryDto,
  UpdateQrLinkDto,
} from './dto/qr-link.dto';
import {
  CreateTableDto,
  ListTablesQueryDto,
  SetLayoutDto,
  UpdateTableDto,
} from './dto/table.dto';
import { type TableActor, TablesService } from './tables.service';

const actorOf = (req: AuthRequest): TableActor => ({
  userId: req.user!.userId,
  role: req.user!.role,
});

@ApiTags('tables & QR')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({
  description: 'INSUFFICIENT_PERMISSION, BRANCH_ACCESS_DENIED',
})
@ApiConflictResponse({ description: 'SHOP_NOT_SET_UP (run npm run db:seed)' })
@Controller('tables')
export class TablesController {
  constructor(private readonly tables: TablesService) {}

  @Get()
  @RequirePermissions('table.view')
  @ApiOperation({
    summary: 'Tables and counter QRs (only branches you work in)',
  })
  @ApiOkResponse({ description: 'Tables, T2 before T10, counters last' })
  async list(@Query() query: ListTablesQueryDto, @Req() req: AuthRequest) {
    return { success: true, data: await this.tables.list(query, actorOf(req)) };
  }

  @Post()
  @RequirePermissions('table.create')
  @ApiOperation({
    summary: 'Add a table or a counter QR',
    description: 'The server makes the random QR token.',
  })
  @ApiCreatedResponse({ description: 'The new table with its token' })
  @ApiNotFoundResponse({ description: 'BRANCH_NOT_FOUND' })
  @ApiConflictResponse({ description: 'TABLE_NAME_TAKEN' })
  async create(@Body() dto: CreateTableDto, @Req() req: AuthRequest) {
    return { success: true, data: await this.tables.create(dto, actorOf(req)) };
  }

  @Put('layout')
  @RequirePermissions('table.edit')
  @ApiOperation({ summary: 'Save tables moved on the table map' })
  @ApiOkResponse({ description: 'The moved tables' })
  @ApiBadRequestResponse({ description: 'TABLE_LAYOUT_INVALID' })
  @ApiNotFoundResponse({ description: 'TABLE_NOT_FOUND' })
  async setLayout(@Body() dto: SetLayoutDto, @Req() req: AuthRequest) {
    return {
      success: true,
      data: await this.tables.setLayout(dto, actorOf(req)),
    };
  }

  @Get(':id')
  @RequirePermissions('table.view')
  @ApiOperation({ summary: 'One table' })
  @ApiNotFoundResponse({ description: 'TABLE_NOT_FOUND' })
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest) {
    return { success: true, data: await this.tables.get(id, actorOf(req)) };
  }

  @Patch(':id')
  @RequirePermissions('table.edit')
  @ApiOperation({
    summary: 'Change name, area, seats, on/off or its spot on the map',
  })
  @ApiNotFoundResponse({ description: 'TABLE_NOT_FOUND' })
  @ApiConflictResponse({ description: 'TABLE_NAME_TAKEN' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTableDto,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.tables.update(id, dto, actorOf(req)),
    };
  }

  @Post(':id/token/regenerate')
  @HttpCode(200)
  @RequirePermissions('table.edit')
  @ApiOperation({
    summary: 'New QR token: the old printed QR stops working at once',
  })
  @ApiOkResponse({ description: 'The table with its new token' })
  @ApiNotFoundResponse({ description: 'TABLE_NOT_FOUND' })
  async regenerate(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.tables.regenerateToken(id, actorOf(req)),
    };
  }

  @Delete(':id')
  @RequirePermissions('table.delete')
  @ApiOperation({ summary: 'Delete a table (its QR stops working)' })
  @ApiNotFoundResponse({ description: 'TABLE_NOT_FOUND' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthRequest,
  ) {
    return { success: true, data: await this.tables.remove(id, actorOf(req)) };
  }
}

@ApiTags('tables & QR')
@ApiBearerAuth('bearer')
@ApiCookieAuth('accessToken')
@ApiForbiddenResponse({
  description: 'INSUFFICIENT_PERMISSION, BRANCH_ACCESS_DENIED',
})
@Controller('qr-links')
export class QrLinksController {
  constructor(private readonly tables: TablesService) {}

  @Get()
  @RequirePermissions('table.view')
  @ApiOperation({ summary: 'WiFi, map, Facebook and Telegram QR cards' })
  async list(@Query() query: ListQrLinksQueryDto, @Req() req: AuthRequest) {
    return {
      success: true,
      data: await this.tables.listLinks(query, actorOf(req)),
    };
  }

  @Post()
  @RequirePermissions('table.edit')
  @ApiOperation({ summary: 'Add a QR card' })
  @ApiBadRequestResponse({ description: 'QR_LINK_INVALID' })
  @ApiNotFoundResponse({ description: 'BRANCH_NOT_FOUND' })
  async create(@Body() dto: CreateQrLinkDto, @Req() req: AuthRequest) {
    return {
      success: true,
      data: await this.tables.createLink(dto, actorOf(req)),
    };
  }

  @Patch(':id')
  @RequirePermissions('table.edit')
  @ApiOperation({ summary: 'Change a QR card (type and branch stay)' })
  @ApiBadRequestResponse({ description: 'QR_LINK_INVALID' })
  @ApiNotFoundResponse({ description: 'QR_LINK_NOT_FOUND' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateQrLinkDto,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.tables.updateLink(id, dto, actorOf(req)),
    };
  }

  @Delete(':id')
  @RequirePermissions('table.edit')
  @ApiOperation({ summary: 'Delete a QR card' })
  @ApiNotFoundResponse({ description: 'QR_LINK_NOT_FOUND' })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthRequest,
  ) {
    return {
      success: true,
      data: await this.tables.removeLink(id, actorOf(req)),
    };
  }
}

@ApiTags('public (guest app)')
@Controller('public/qr')
export class PublicQrController {
  constructor(private readonly tables: TablesService) {}

  @Public()
  @Get(':token')
  @ApiOperation({
    summary: 'What a scanned QR code points to (no sign-in)',
    description:
      'Only an active table of an open, active branch resolves. A regenerated, switched-off or deleted QR answers 404 QR_INVALID.',
  })
  @ApiOkResponse({ description: '{ table, branch }' })
  @ApiNotFoundResponse({ description: 'QR_INVALID' })
  async resolve(@Param('token') token: string) {
    return { success: true, data: await this.tables.resolveToken(token) };
  }
}
