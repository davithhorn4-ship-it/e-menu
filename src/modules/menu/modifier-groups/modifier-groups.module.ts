import { Module } from '@nestjs/common';

import { ShopsModule } from 'src/modules/shops/shops.module';
import { ModifierGroupsController } from './modifier-groups.controller';
import { ModifierGroupsService } from './modifier-groups.service';

@Module({
  imports: [ShopsModule],
  providers: [ModifierGroupsService],
  controllers: [ModifierGroupsController],
})
export class ModifierGroupsModule {}
