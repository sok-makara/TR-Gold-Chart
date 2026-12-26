export interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

const FIXED: Record<string, number> = {
  '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '45m': 2700,
  '1h': 3600, '2h': 7200, '3h': 10800, '4h': 14400, '1d': 86400,
};

export const TIMEFRAMES = [...Object.keys(FIXED), '1w', '1M', '1y'];

/** Same rule as the API: start time (UTC) of the candle that contains `time`. */
export function periodStart(time: number, timeframe: string): number {
  if (timeframe in FIXED) return time - (time % FIXED[timeframe]);
  if (timeframe === '1w') return time - ((time - 4 * 86400) % (7 * 86400)); // Monday
  const d = new Date(time * 1000);
  return Date.UTC(d.getUTCFullYear(), timeframe === '1y' ? 0 : d.getUTCMonth(), 1) / 1000;
}

export function sma(bars: Bar[], period: number) {
  const out: { time: number; value: number }[] = [];
  let sum = 0;
  bars.forEach((b, i) => {
    sum += b.close;
    if (i >= period) sum -= bars[i - period].close;
    if (i >= period - 1) out.push({ time: b.time, value: sum / period });
  });
  return out;
}

export function ema(bars: Bar[], period: number) {
  if (bars.length < period) return [];
  const k = 2 / (period + 1);
  let value = bars.slice(0, period).reduce((s, b) => s + b.close, 0) / period;
  const out = [{ time: bars[period - 1].time, value }];
  for (const b of bars.slice(period)) {
    value += (b.close - value) * k;
    out.push({ time: b.time, value });
  }
  return out;
}
