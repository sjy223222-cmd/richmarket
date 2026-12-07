import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ProductsService } from './products.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@Controller('api/v1')
export class ProductsController {
  constructor(private products: ProductsService) {}

  /** 공개 — 몰 상품 목록(스토어상품 + 공식상품) */
  @Get('products') list(@Query('category') category?: string, @Query('sellerId') sellerId?: string) {
    return { category, sellerId, items: [] }; // TODO: 목록 조회 + 페이지네이션 구현
  }

  @Get('products/:id') detail(@Param('id') id: string) { return this.products.findById(Number(id)); }

  @UseGuards(JwtAuthGuard)
  @Post('seller/products') create(@CurrentUser() user: AuthUser, @Body() dto: { name: string; category: string; price: number; listPrice: number; shippingFee: number; options: string[]; emoji?: string }) {
    // TODO: sellerId를 user.id에서 resolve 후 assertApproved 통과 시 생성
    return { received: dto, by: user.id };
  }
}
