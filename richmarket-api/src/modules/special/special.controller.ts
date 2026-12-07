import { Body, Controller, Get, Param, Post, Put, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { SpecialService } from './special.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { ROLES_KEY, RolesGuard } from '../../common/guards/roles.guard';

@Controller('api/v1')
export class SpecialController {
  constructor(private sp: SpecialService) {}

  @Get('market/warehouse') warehouse() { return this.sp.warehouse(); }

  @Get('market/expiring') expiring(@Query('days') days: string) { return this.sp.expiring(Number(days)); }

  @Get('used/items') usedList() { return this.sp.usedList(); }

  @UseGuards(JwtAuthGuard)
  @Post('used/items') usedCreate(@CurrentUser() u: AuthUser, @Body() b: any) { return this.sp.usedCreate(u.id, b); }

  @UseGuards(JwtAuthGuard)
  @Post('cooking/recipe') recipe(@CurrentUser() u: AuthUser, @Body() b: any) { return this.sp.recipe(b.dish); }

  @UseGuards(JwtAuthGuard)
  @Post('search/ai') searchAi(@CurrentUser() u: AuthUser, @Body() b: any) { return this.sp.searchAi(b.q); }

  @Get('products/:id/size-recommend')
  sizeRec(@Param('id') id: string, @Query('bust') bust: string, @Query('waist') waist: string) {
    return this.sp.sizeRec(Number(id), bust ? Number(bust) : undefined, waist ? Number(waist) : undefined);
  }

  @UseGuards(JwtAuthGuard)
  @Get('settings/prefs') prefsGet(@CurrentUser() u: AuthUser) { return this.sp.prefsGet(u.id); }

  @UseGuards(JwtAuthGuard)
  @Put('settings/prefs') prefsPut(@CurrentUser() u: AuthUser, @Body() b: any) { return this.sp.prefsPut(u.id, b); }

  @UseGuards(JwtAuthGuard)
  @Get('shipping/track/:orderId') track(@CurrentUser() u: AuthUser, @Param('orderId') id: string) { return this.sp.track(Number(id), u.id); }
}
