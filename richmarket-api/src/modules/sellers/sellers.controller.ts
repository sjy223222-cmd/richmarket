import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { SellersService } from './sellers.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

class ApplyDto {
  storeName!: string; bizNo!: string; uptae!: string; cats!: string[]; intro?: string;
  bank!: string; bankNo!: string; holder!: string; cycle!: string; erpLinked!: boolean;
}

@Controller('api/v1/seller')
@UseGuards(JwtAuthGuard)
export class SellersController {
  constructor(private sellers: SellersService) {}

  @Get('me') me(@CurrentUser() user: AuthUser) { return this.sellers.findByUserId(user.id); }

  @Post('apply') apply(@CurrentUser() user: AuthUser, @Body() dto: ApplyDto) { return this.sellers.apply(user.id, dto); }

  @Patch('bank/verify') verifyBank(@CurrentUser() user: AuthUser, @Body() b: { bankNo: string; holder: string }) {
    return this.sellers.verifyBankAccount(b.bankNo, b.holder);
  }
}
