import { Module } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsPublicController } from './payments.public.controller';
import { PaymentsWebhookController } from './payments.webhook.controller';
import { PaymentsService } from './payments.service';
import { TossPaymentsAdapter } from '../../adapters/toss-payments.adapter';
import { OrdersModule } from '../orders/orders.module';

@Module({
  controllers: [PaymentsController, PaymentsWebhookController, PaymentsPublicController],
  providers: [PaymentsService, TossPaymentsAdapter],
  imports: [OrdersModule],
})
export class PaymentsModule {}
