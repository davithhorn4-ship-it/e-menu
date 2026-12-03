import { Module } from '@nestjs/common';

import { AuditModule } from 'src/modules/audit/audit.module';
import { BranchesModule } from 'src/modules/branches/branches.module';
import { ShopsModule } from 'src/modules/shops/shops.module';
import { TablesModule } from 'src/modules/tables/tables.module';
import { CheckoutService } from './checkout.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { PaymentsController } from './payments.controller';
import { BakongClient } from './bakong.client';
import { PaymentsService } from './payments.service';
import { PublicOrdersController } from './public-orders.controller';

@Module({
  imports: [ShopsModule, BranchesModule, TablesModule, AuditModule],
  providers: [OrdersService, CheckoutService, PaymentsService, BakongClient],
  controllers: [OrdersController, PublicOrdersController, PaymentsController],
  exports: [OrdersService],
})
export class OrdersModule {}
