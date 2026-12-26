import { BadRequestException, Controller, Get, MessageEvent, Query, Sse } from '@nestjs/common';
import { Observable, filter, map } from 'rxjs';
import { CandlesService } from './candles.service';
import { SYMBOLS, Symbol, TIMEFRAMES } from './market';

function checkSymbol(value: unknown): Symbol {
  if (!SYMBOLS.includes(value as Symbol)) {
    throw new BadRequestException(`symbol must be one of ${SYMBOLS.join(', ')}`);
  }
  return value as Symbol;
}

@Controller('api')
export class CandlesController {
  constructor(private readonly candles: CandlesService) {}

  @Get('candles')
  async list(
    @Query('symbol') symbol: string,
    @Query('timeframe') timeframe = '1h',
    @Query('limit') limit = '500',
    @Query('before') before?: string,
  ) {
    const s = checkSymbol(symbol);
    if (!Object.hasOwn(TIMEFRAMES, timeframe)) {
      throw new BadRequestException(`timeframe must be one of ${Object.keys(TIMEFRAMES).join(', ')}`);
    }
    const n = Math.min(Math.max(Math.trunc(Number(limit)) || 500, 1), 1000);
    return { source: this.candles.source, candles: await this.candles.getCandles(s, timeframe, n, Number(before) || undefined) };
  }

  @Sse('stream')
  stream(@Query('symbol') symbol: string): Observable<MessageEvent> {
    const s = checkSymbol(symbol);
    return this.candles.ticks.pipe(
      filter((t) => t.symbol === s),
      map((t) => ({ data: t })),
    );
  }
}
