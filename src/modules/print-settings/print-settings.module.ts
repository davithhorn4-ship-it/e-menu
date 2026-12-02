import { Module } from '@nestjs/common';

import { AuditModule } from 'src/modules/audit/audit.module';
import { BranchesModule } from 'src/modules/branches/branches.module';
import { PrintSettingsController } from './print-settings.controller';
import { PrintSettingsService } from './print-settings.service';

@Module({
  imports: [BranchesModule, AuditModule],
  providers: [PrintSettingsService],
  controllers: [PrintSettingsController],
})
export class PrintSettingsModule {}
