import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Subject } from 'rxjs';
import { PrismaService } from './prisma.service';
import { BASE_SECONDS, Bar, SYMBOLS, Symbol, TIMEFRAMES, Tick, aggregate, bucket } from './market';
import { SAMPLE_PRICE, sampleHistory } from './sample';
import { isMarketOpen } from './market-hours';
import { backfill } from './backfill';

@Injectable()
export class CandlesService implements OnModuleInit, OnModuleDestroy {
  readonly source = process.env.DATA_SOURCE === 'sample' ? 'sample' : 'live';
  readonly ticks = new Subject<Tick>();
  private readonly log = new Logger(CandlesService.name);
  private last: Partial<Record<Symbol, number>> = {};
  private timer?: NodeJS.Timeout;
  private filler?: NodeJS.Timeout;
  private stopped = false;

  constructor(private readonly db: PrismaService) {}

  async onModuleInit() {
    if (this.source === 'sample') await this.seedSample();
    this.log.log(`Data source: ${this.source}`);
    void this.start();
  }

  onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearInterval(this.filler);
  }

  private async start() {
    if (this.source === 'live') {
      const fill = () =>
        backfill(this.db, (text) => this.log.warn(text))
          .then(() => this.log.log('Gap fill finished'))
          .catch((e: Error) => this.log.warn(`Gap fill: ${e.message}`));
      await fill();
      if (this.stopped) return;
      this.filler = setInterval(() => void fill(), 30 * 60_000);
    }
    void this.loop();
  }

  async getCandles(symbol: Symbol, timeframe: string, limit: number, before?: number): Promise<Bar[]> {
    const { base, per } = TIMEFRAMES[timeframe];
    const rows = await this.db.candle.findMany({
      where: { source: this.source, symbol, interval: base, time: before ? { lt: Math.trunc(before) } : undefined },
      orderBy: { time: 'desc' },
      take: limit * per,
      select: { time: true, open: true, high: true, low: true, close: true },
    });
    const bars = aggregate(rows.reverse(), timeframe);
    // The oldest group can be cut off by `take`, so drop it when we hit the limit.
    if (per > 1 && rows.length === limit * per) bars.shift();
    return bars.slice(-limit);
  }

  /** Sample data is rebuilt on every start so there is never a time gap. */
  private async seedSample() {
    const now = Math.floor(Date.now() / 1000);
    await this.db.candle.deleteMany({ where: { source: 'sample' } });
    for (const symbol of SYMBOLS) {
      const { minutes, hours, days } = sampleHistory(symbol, now);
      const rows = [
        ...days.map((b) => ({ ...b, source: 'sample', symbol, interval: '1d' })),
        ...hours.map((b) => ({ ...b, source: 'sample', symbol, interval: '1h' })),
        ...minutes.map((b) => ({ ...b, source: 'sample', symbol, interval: '1m' })),
      ];
      for (let i = 0; i < rows.length; i += 2000) {
        await this.db.candle.createMany({ data: rows.slice(i, i + 2000) });
      }
      this.last[symbol] = minutes[minutes.length - 1].close;
    }
  }

  /** Waits for each round to finish before starting the next one. */
  private async loop() {
    for (const symbol of SYMBOLS) {
      const now = Math.floor(Date.now() / 1000);
      if (this.source === 'live' && !isMarketOpen(now)) continue;
      try {
        const price = this.source === 'live' ? await this.fetchLive(symbol) : this.fakePrice(symbol);
        // An unchanged price (holiday, frozen feed) must not create new flat candles.
        if (this.source === 'live' && price === this.last[symbol]) continue;
        this.last[symbol] = price;
        await this.addTick({ symbol, price, time: now });
      } catch (e) {
        this.log.warn(`${symbol}: ${(e as Error).message}`);
      }
    }
    const seconds = this.source === 'live' ? Math.max(Number(process.env.POLL_SECONDS) || 10, 5) : 1;
    if (!this.stopped) this.timer = setTimeout(() => void this.loop(), seconds * 1000);
  }

  private fakePrice(symbol: Symbol) {
    const prev = this.last[symbol] ?? SAMPLE_PRICE[symbol];
    const price = Math.round(prev * (1 + (Math.random() - 0.5) * 0.0002) * 1000) / 1000;
    this.last[symbol] = price;
    return price;
  }

  private async fetchLive(symbol: Symbol): Promise<number> {
    const metal = symbol.slice(0, 3); // XAU or XAG
    const res = await fetch(`https://api.gold-api.com/price/${metal}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`price API returned ${res.status}`);
    const price = Number(((await res.json()) as { price?: unknown }).price);
    if (!Number.isFinite(price) || price <= 0) throw new Error('price API returned no price');
    return price;
  }

  private async addTick(tick: Tick) {
    const { symbol, price } = tick;
    for (const [interval, seconds] of Object.entries(BASE_SECONDS)) {
      const key = { source: this.source, symbol, interval, time: bucket(tick.time, seconds) };
      const where = { source_symbol_interval_time: key };
      const old = await this.db.candle.findUnique({ where });
      await this.db.candle.upsert({
        where,
        create: { ...key, open: price, high: price, low: price, close: price },
        update: {
          high: Math.max(old?.high ?? price, price),
          low: Math.min(old?.low ?? price, price),
          close: price,
        },
      });
    }
    this.ticks.next(tick);
  }
}
