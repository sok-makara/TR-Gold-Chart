import { Module } from '@nestjs/common';
import { CandlesController } from './candles.controller';
import { CandlesService } from './candles.service';
import { PrismaService } from './prisma.service';

@Module({
  controllers: [CandlesController],
  providers: [PrismaService, CandlesService],
})
export class AppModule {}
