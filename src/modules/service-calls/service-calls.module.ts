import { Module } from '@nestjs/common';

import { BranchesModule } from 'src/modules/branches/branches.module';
import { TablesModule } from 'src/modules/tables/tables.module';
import {
  PublicServiceCallsController,
  ServiceCallsController,
} from './service-calls.controller';
import { ServiceCallsService } from './service-calls.service';

@Module({
  imports: [BranchesModule, TablesModule],
  providers: [ServiceCallsService],
  controllers: [ServiceCallsController, PublicServiceCallsController],
})
export class ServiceCallsModule {}
