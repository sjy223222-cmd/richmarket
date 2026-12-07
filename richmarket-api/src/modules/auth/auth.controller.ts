import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { JoinDto, LoginDto, SocialLoginDto, UpdateMarketingAgreeDto } from './dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@Controller('api/v1/auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Post('join') join(@Body() dto: JoinDto) { return this.auth.join(dto); }
  @Post('login') login(@Body() dto: LoginDto) { return this.auth.login(dto); }
  @Post('social/:provider') social(@Body() dto: SocialLoginDto) { return this.auth.socialLogin(dto.provider, dto.accessToken, ''); }

  @UseGuards(JwtAuthGuard)
  @Get('me') me(@CurrentUser() user: AuthUser) { return user; }

  @UseGuards(JwtAuthGuard)
  @Post('logout') logout(@CurrentUser() user: AuthUser) { return this.auth.logout(user.id); }
}
