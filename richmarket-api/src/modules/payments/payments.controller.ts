import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PaymentsService } from './payments.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@Controller('api/v1/payments')
@UseGuards(JwtAuthGuard)
export class PaymentsController {
  constructor(private payments: PaymentsService, private config: ConfigService) {}

  /** 클라이언트(토스 위젯 성공 콜백) → 서버 승인 검증 */
  @Post('confirm')
  confirm(@CurrentUser() user: AuthUser, @Body() b: { paymentKey: string; orderId: string }) {
    return this.payments.confirmPayment(user.id, b);
  }
}
