import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { SellersModule } from '../sellers/sellers.module';

@Module({ controllers: [ProductsController], providers: [ProductsService], imports: [SellersModule], exports: [ProductsService] })
export class ProductsModule {}
