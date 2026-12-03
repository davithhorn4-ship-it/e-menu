import { Module } from '@nestjs/common';

import { AuditModule } from 'src/modules/audit/audit.module';
import { ShopsModule } from 'src/modules/shops/shops.module';
import {
  MenuPublishController,
  MenuVersionsController,
} from './menu-versions.controller';
import { MenuVersionsService } from './menu-versions.service';

@Module({
  imports: [ShopsModule, AuditModule],
  providers: [MenuVersionsService],
  controllers: [MenuPublishController, MenuVersionsController],
  exports: [MenuVersionsService],
})
export class MenuVersionsModule {}
