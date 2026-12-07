import { Module } from '@nestjs/common';
import { CampaignsController } from './campaigns.controller';
import { CampaignsService } from './campaigns.service';
import { ErpAdapter } from '../../adapters/erp.adapter';

@Module({ controllers: [CampaignsController], providers: [CampaignsService, ErpAdapter] })
export class CampaignsModule {}
