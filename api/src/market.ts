export const SYMBOLS = ['XAUUSD', 'XAGUSD'] as const;
export type Symbol = (typeof SYMBOLS)[number];

export type Base = '1m' | '1h' | '1d';

export const BASE_SECONDS: Record<Base, number> = { '1m': 60, '1h': 3600, '1d': 86400 };

/** `per` = the most base candles that fit in one candle. "1M" is one month. */
export const TIMEFRAMES: Record<string, { base: Base; per: number }> = {
  '1m': { base: '1m', per: 1 },
  '3m': { base: '1m', per: 3 },
  '5m': { base: '1m', per: 5 },
  '15m': { base: '1m', per: 15 },
  '30m': { base: '1m', per: 30 },
  '45m': { base: '1m', per: 45 },
  '1h': { base: '1h', per: 1 },
  '2h': { base: '1h', per: 2 },
  '3h': { base: '1h', per: 3 },
  '4h': { base: '1h', per: 4 },
  '1d': { base: '1d', per: 1 },
  '1w': { base: '1d', per: 7 },
  '1M': { base: '1d', per: 31 },
  '1y': { base: '1d', per: 366 },
};

export interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface Tick {
  symbol: Symbol;
  price: number;
  time: number;
}

export const bucket = (time: number, seconds: number) => time - (time % seconds);

const FIXED: Record<string, number> = {
  '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '45m': 2700,
  '1h': 3600, '2h': 7200, '3h': 10800, '4h': 14400, '1d': 86400,
};

/** Start time (UTC) of the candle that contains `time`. */
export function periodStart(time: number, timeframe: string): number {
  if (timeframe in FIXED) return bucket(time, FIXED[timeframe]);
  if (timeframe === '1w') return bucket(time - 4 * 86400, 7 * 86400) + 4 * 86400; // Monday
  const d = new Date(time * 1000);
  return Date.UTC(d.getUTCFullYear(), timeframe === '1y' ? 0 : d.getUTCMonth(), 1) / 1000;
}

/** Merge sorted small candles into bigger ones. */
export function aggregate(bars: Bar[], timeframe: string): Bar[] {
  const out: Bar[] = [];
  for (const b of bars) {
    const time = periodStart(b.time, timeframe);
    const last = out[out.length - 1];
    if (last && last.time === time) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
    } else {
      out.push({ time, open: b.open, high: b.high, low: b.low, close: b.close });
    }
  }
  return out;
}
