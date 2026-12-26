import { Module } from '@nestjs/common';
import { AuthController, UserStore } from './auth';
import { CandlesController } from './candles.controller';
import { CandlesService } from './candles.service';
import { PrismaService } from './prisma.service';

@Module({
  controllers: [CandlesController, AuthController],
  providers: [PrismaService, CandlesService, UserStore],
})
export class AppModule {}
