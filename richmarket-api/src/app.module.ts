import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import configuration from './config/configuration';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { SellersModule } from './modules/sellers/sellers.module';
import { ProductsModule } from './modules/products/products.module';
import { OrdersModule } from './modules/orders/orders.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { AvatarModule } from './modules/avatar/avatar.module';
import { SpecialModule } from './modules/special/special.module';
import { CouponModule } from './modules/coupon/coupon.module';
import { SupportModule } from './modules/support/support.module';
import { DiscoveryModule } from './modules/discovery/discovery.module';
import { AdsModule } from './modules/ads/ads.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { PrototypesModule } from './modules/prototypes/prototypes.module';
import { CampaignsModule } from './modules/campaigns/campaigns.module';
import { SettlementModule } from './modules/settlement/settlement.module';
import { AdminModule } from './modules/admin/admin.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration] }),
    AuthModule,
    UsersModule,
    SellersModule,
    ProductsModule,
    OrdersModule,
    PaymentsModule,
    NotificationsModule,
    SettlementModule,
    CampaignsModule,
    PrototypesModule,
    IntegrationsModule,
    DiscoveryModule, AdsModule,
    DeliveryModule,
    AvatarModule,
  SpecialModule,
  CouponModule,
  SupportModule,
    AdminModule,
  ],
})
export class AppModule {}
