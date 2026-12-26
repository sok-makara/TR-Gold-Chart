import { PrismaClient } from '@prisma/client';
import { SYMBOLS } from './market';

const DAY = 86_400_000;
// How far back each candle size is checked for missing data.
const RANGES = [['1m', 'm1', 7 * DAY], ['1h', 'h1', 60 * DAY], ['1d', 'd1', 730 * DAY]] as const;

/** Replaces recent live candles with Dukascopy history, so time the API was off has no hole. */
export async function backfill(db: PrismaClient, warn: (text: string) => void) {
  // Flat candles were recorded while the price did not move (market closed).
  await db.$executeRawUnsafe(
    `DELETE FROM Candle WHERE source = 'live' AND open = high AND high = low AND low = close`,
  );
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getHistoricalRates } = require('dukascopy-node');
  for (const symbol of SYMBOLS) {
    for (const [interval, timeframe, range] of RANGES) {
      try {
        const rows: { timestamp: number; open: number; high: number; low: number; close: number }[] =
          await getHistoricalRates({
            instrument: symbol.toLowerCase(),
            dates: { from: new Date(Date.now() - range), to: new Date() },
            timeframe,
            format: 'json',
            retryCount: 2,
          });
        for (let i = 0; i < rows.length; i += 2000) {
          const data = rows.slice(i, i + 2000).map((r) => ({
            source: 'live', symbol, interval, time: Math.floor(r.timestamp / 1000),
            open: r.open, high: r.high, low: r.low, close: r.close,
          }));
          const time = { gte: data[0].time, lte: data[data.length - 1].time };
          await db.$transaction([
            db.candle.deleteMany({ where: { source: 'live', symbol, interval, time } }),
            db.candle.createMany({ data }),
          ]);
        }
      } catch (e) {
        warn(`Gap fill ${symbol} ${interval}: ${(e as Error).message}`);
      }
    }
  }
}
