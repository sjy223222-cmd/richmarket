import { Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { SolapiAdapter } from '../../adapters/solapi.adapter';

@Module({ providers: [NotificationsService, SolapiAdapter], exports: [NotificationsService] })
export class NotificationsModule {}
