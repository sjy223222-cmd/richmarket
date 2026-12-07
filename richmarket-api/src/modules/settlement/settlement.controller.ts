import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { SettlementService } from './settlement.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@Controller('api/v1/seller/settlements')
@UseGuards(JwtAuthGuard)
export class SettlementController {
  constructor(private settlement: SettlementService) {}

  @Get() rows(@CurrentUser() user: AuthUser, @Query('year') year?: string) {
    return this.settlement.rowsBySeller(user.sellerId!);
  }
}
