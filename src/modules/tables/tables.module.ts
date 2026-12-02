import { Module } from '@nestjs/common';

import { AuditModule } from 'src/modules/audit/audit.module';
import { BranchesModule } from 'src/modules/branches/branches.module';
import { ShopsModule } from 'src/modules/shops/shops.module';
import {
  PublicQrController,
  QrLinksController,
  TablesController,
} from './tables.controller';
import { TablesService } from './tables.service';

@Module({
  imports: [ShopsModule, BranchesModule, AuditModule],
  providers: [TablesService],
  exports: [TablesService],
  controllers: [TablesController, QrLinksController, PublicQrController],
})
export class TablesModule {}
