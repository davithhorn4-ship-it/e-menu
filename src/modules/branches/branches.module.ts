import { Module } from '@nestjs/common';

import { AuditModule } from 'src/modules/audit/audit.module';
import { ShopsModule } from 'src/modules/shops/shops.module';
import { BranchAccessService } from './branch-access.service';
import { BranchesController } from './branches.controller';
import { BranchesService } from './branches.service';

@Module({
  imports: [ShopsModule, AuditModule],
  providers: [BranchesService, BranchAccessService],
  exports: [BranchAccessService],
  controllers: [BranchesController],
})
export class BranchesModule {}
