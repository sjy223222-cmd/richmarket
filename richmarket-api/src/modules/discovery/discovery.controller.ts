import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { DiscoveryService } from './discovery.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@Controller('api/v1/discovery')
export class DiscoveryController {
  constructor(private d: DiscoveryService) {}

  @Get('trending') trending() { return this.d.trending(); }

  @Get('today') todayProducts() { return this.d.todayProducts(); }

  @Post('search') search(@Body() b: { kw: string }) { return this.d.recordSearch(b.kw || ''); }

  @Get('price-history/:productId') priceHistory(@Param('productId') p: string) { return this.d.priceHistory(Number(p)); }

  @Get('keywords/:productId') keywords(@Param('productId') p: string) { return this.d.reviewKeywords(Number(p)); }

  @Get('qna/:productId') qna(@Param('productId') p: string) { return this.d.qnaList(Number(p)); }

  @UseGuards(JwtAuthGuard)
  @Post('qna/:productId') ask(@Param('productId') p: string, @CurrentUser() u: AuthUser, @Body() b: { question: string }) {
    return this.d.askQna(Number(p), u.id, b.question || '');
  }
}
