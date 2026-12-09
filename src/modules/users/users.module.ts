import { Module } from '@nestjs/common';

import { LocalFileStorage } from 'src/common/storage/local-file-storage';
import { AuditModule } from 'src/modules/audit/audit.module';
import { BranchesModule } from 'src/modules/branches/branches.module';
import { StaffShiftsController } from './staff-shifts.controller';
import { StaffShiftsService } from './staff-shifts.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [BranchesModule, AuditModule],
  providers: [UsersService, StaffShiftsService, LocalFileStorage],
  exports: [UsersService, StaffShiftsService],
  controllers: [UsersController, StaffShiftsController],
})
export class UsersModule {}
