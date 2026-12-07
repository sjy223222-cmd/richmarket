import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@Controller('api/v1')
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(private orders: OrdersService) {}

  @Post('orders')
  create(@CurrentUser() user: AuthUser, @Body() b: { items: { productId: number; optionId?: number; qty: number }[] }) {
    return this.orders.create(user.id, b.items);
  }

  @Get('orders') myOrders(@CurrentUser() user: AuthUser) { return this.orders.listByBuyer(user.id); }

  @Post('orders/:orderNo/confirm') confirm(@CurrentUser() user: AuthUser, @Param('orderNo') orderNo: string) {
    return this.orders.confirm(user.id, orderNo);
  }

  @Patch('seller/orders/:id/status') advance(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.orders.advance(Number(id), user.sellerId!);
  }
}
