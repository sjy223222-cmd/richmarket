import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { UsersService } from './users.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { UpdateMarketingAgreeDto } from '../auth/dto';

@Controller('api/v1/me')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private users: UsersService) {}

  @Get() me(@CurrentUser() user: AuthUser) { return user; }

  /** 마케팅 수신동의 변경 — 해제 시 알림톡 마케팅 발송 대상에서 즉시 제외(§10) */
  @Patch('marketing-agree') setAgree(@CurrentUser() user: AuthUser, @Body() dto: UpdateMarketingAgreeDto) {
    return this.users.updateMarketingAgree(user.id, dto.agree === 'true');
  }
}
