import { Module } from '@nestjs/common';

import { ShopsModule } from 'src/modules/shops/shops.module';
import { AuditService } from './audit.service';

/** Import this module in any module whose service records audit entries. */
@Module({
  imports: [ShopsModule],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
