import { Module } from '@nestjs/common';

import { LocalFileStorage } from 'src/common/storage/local-file-storage';
import { BranchesModule } from 'src/modules/branches/branches.module';
import { ShopsModule } from 'src/modules/shops/shops.module';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  imports: [ShopsModule, BranchesModule],
  providers: [ProductsService, LocalFileStorage],
  controllers: [ProductsController],
})
export class ProductsModule {}
