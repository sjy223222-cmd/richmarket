import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CampaignsService } from './campaigns.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@Controller('api/v1/seller/campaigns')
@UseGuards(JwtAuthGuard)
export class CampaignsController {
  constructor(private campaigns: CampaignsService) {}

  @Get('segment/count') count(@CurrentUser() u: AuthUser, @Query() q: { age?: string; gender?: string; region?: string; cats?: string }) {
    return this.campaigns.segmentCount(u.sellerId!, { ...q, cats: q.cats?.split(',') });
  }

  @Post() send(@CurrentUser() u: AuthUser, @Body() dto: { name: string; channel: 'alimtalk' | 'sms' | 'email'; templateId: string; segment: { age?: string; gender?: string; region?: string; cats?: string[] }; message: string }) {
    return this.campaigns.send(u.sellerId!, dto);
  }

  @Get(':id/result') result(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.campaigns.result(u.sellerId!, Number(id)); }
  @Get() history(@CurrentUser() u: AuthUser) { return this.campaigns.history(u.sellerId!); }
}
