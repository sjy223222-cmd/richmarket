import { Body, Controller, Get, Param, Post, SetMetadata, UseGuards } from '@nestjs/common';
import { DeliveryService } from './delivery.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { ROLES_KEY, RolesGuard } from '../../common/guards/roles.guard';

@Controller('api/v1/delivery')
export class DeliveryController {
  constructor(private d: DeliveryService) {}

  @Get('stores') stores() { return this.d.stores(); }

  @Get('stores/:id') detail(@Param('id') id: string) { return this.d.detail(Number(id)); }

  @UseGuards(JwtAuthGuard)
  @Post('orders') create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.d.createOrder(u.id, b); }

  @UseGuards(JwtAuthGuard)
  @Get('orders') mine(@CurrentUser() u: AuthUser) { return this.d.myOrders(u.id); }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @SetMetadata(ROLES_KEY, ['admin'])
  @Get('admin/orders') adminOrders() { return this.d.adminOrders(); }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @SetMetadata(ROLES_KEY, ['admin'])
  @Post('orders/:id/status') advance(@Param('id') id: string, @Body() b: { status: string }) {
    return this.d.advance(Number(id), b.status);
  }
}
