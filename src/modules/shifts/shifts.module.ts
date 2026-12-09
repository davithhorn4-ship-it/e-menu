import { Module } from '@nestjs/common';

import { AuditModule } from 'src/modules/audit/audit.module';
import { BranchesModule } from 'src/modules/branches/branches.module';
import { ShopsModule } from 'src/modules/shops/shops.module';
import { CashMovementsController } from './cash-movements.controller';
import { ShiftsController } from './shifts.controller';
import { ShiftStartsController } from './shift-starts.controller';
import { ShiftsService } from './shifts.service';

@Module({
  imports: [ShopsModule, BranchesModule, AuditModule],
  providers: [ShiftsService],
  controllers: [
    ShiftsController,
    ShiftStartsController,
    CashMovementsController,
  ],
})
export class ShiftsModule {}
