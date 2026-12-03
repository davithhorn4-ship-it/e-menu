import { Module } from '@nestjs/common';

import { LocalFileStorage } from 'src/common/storage/local-file-storage';
import { AuditModule } from 'src/modules/audit/audit.module';
import { BranchesModule } from 'src/modules/branches/branches.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [BranchesModule, AuditModule],
  providers: [UsersService, LocalFileStorage],
  exports: [UsersService],
  controllers: [UsersController],
})
export class UsersModule {}
