import { Module } from '@nestjs/common';
import { SettlementController } from './settlement.controller';
import { SettlementService } from './settlement.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({ controllers: [SettlementController], providers: [SettlementService], imports: [NotificationsModule], exports: [SettlementService] })
export class SettlementModule {}
