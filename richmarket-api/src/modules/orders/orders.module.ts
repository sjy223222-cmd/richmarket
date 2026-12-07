import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { ProductsModule } from '../products/products.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({ controllers: [OrdersController], providers: [OrdersService], imports: [ProductsModule, NotificationsModule], exports: [OrdersService] })
export class OrdersModule {}
