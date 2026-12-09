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
import { TableBillsController } from './table-bills.controller';
import { TableBillsService } from './table-bills.service';

@Module({
  imports: [ShopsModule, BranchesModule, TablesModule, AuditModule],
  providers: [
    OrdersService,
    CheckoutService,
    PaymentsService,
    TableBillsService,
    BakongClient,
  ],
  controllers: [
    OrdersController,
    PublicOrdersController,
    PaymentsController,
    TableBillsController,
  ],
  exports: [OrdersService],
})
export class OrdersModule {}
