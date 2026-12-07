import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CouponService } from './coupon.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@Controller('api/v1/coupons')
export class CouponController {
  constructor(private cp: CouponService) {}

  @Get() list() { return this.cp.list(); }

  @UseGuards(JwtAuthGuard)
  @Get('my') myCoupons(@CurrentUser() u: AuthUser) { return this.cp.myCoupons(u.id); }

  @UseGuards(JwtAuthGuard)
  @Get('mine') mine(@CurrentUser() u: AuthUser) { return this.cp.mine(u.id); }

  @UseGuards(JwtAuthGuard)
  @Post() create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.cp.create(u.id, b); }

  @UseGuards(JwtAuthGuard)
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() b: any) { return this.cp.update(Number(id), u.id, b); }

  @UseGuards(JwtAuthGuard)
  @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.cp.remove(Number(id), u.id); }

  @UseGuards(JwtAuthGuard)
  @Post(':id/download') download(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.cp.download(Number(id), u.id); }
}
