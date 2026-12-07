import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { AdsService } from './ads.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@Controller('api/v1/ads')
export class AdsController {
  constructor(private ads: AdsService) {}

  @UseGuards(JwtAuthGuard)
  @Get('me') me(@CurrentUser() u: AuthUser) { return this.ads.me(u.id); }

  @UseGuards(JwtAuthGuard)
  @Post('charge') charge(@CurrentUser() u: AuthUser, @Body() b: { amount: number }) { return this.ads.charge(u.id, b.amount); }

  @UseGuards(JwtAuthGuard)
  @Post('bid') bid(@CurrentUser() u: AuthUser, @Body() b: { section: string; product_name: string; amount: number }) {
    return this.ads.bid(u.id, b.section || '', b.product_name || '', b.amount);
  }

  @Get('live') live(@Query('section') section: string) { return this.ads.live(section || 'rank'); }
}
