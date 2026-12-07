import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * 비인증 공개 엔드포인트 — 결제위젯 초기화용 클라이언트 키만 노출.
 * 시크릿 키는 절대 응답에 포함하지 않는다(설계서 §10).
 */
@Controller('api/v1/payments/public')
export class PaymentsPublicController {
  constructor(private config: ConfigService) {}

  @Get('client-key')
  clientKey() {
    return {
      provider: 'toss',
      clientKey: this.config.get<string>('toss.clientKey') ?? null,
      widgetReady: !!this.config.get<string>('toss.clientKey'),
    };
  }
}
