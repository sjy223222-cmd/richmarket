import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { SellersModule } from '../sellers/sellers.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SettlementModule } from '../settlement/settlement.module';

@Module({ controllers: [AdminController], imports: [SellersModule, NotificationsModule, SettlementModule] })
export class AdminModule {}
