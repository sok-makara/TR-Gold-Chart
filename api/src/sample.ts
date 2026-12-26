import { Bar, Symbol, aggregate, bucket } from './market';

// Invented starting levels. These are NOT market prices.
export const SAMPLE_PRICE: Record<Symbol, number> = { XAUUSD: 4000, XAGUSD: 50 };

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Random walk generated backwards from `close`, returned oldest first. */
function walkBack(close: number, endTime: number, step: number, count: number, vol: number): Bar[] {
  const bars: Bar[] = [];
  for (let i = 0; i < count; i++) {
    const open = close * (1 + (Math.random() - 0.5) * vol);
    bars.push({
      time: endTime - i * step,
      open: round(open),
      close: round(close),
      high: round(Math.max(open, close) * (1 + Math.random() * vol * 0.4)),
      low: round(Math.min(open, close) * (1 - Math.random() * vol * 0.4)),
    });
    close = open;
  }
  return bars.reverse();
}

/** 30 days of 1m candles, 2 years of 1h and about 22 years of 1d that join up. */
export function sampleHistory(symbol: Symbol, now: number) {
  const vol = symbol === 'XAGUSD' ? 2 : 1; // silver usually moves more than gold
  const walk = walkBack(SAMPLE_PRICE[symbol], bucket(now, 60), 60, 30 * 1440, 0.0006 * vol);
  const firstHour = bucket(walk[0].time, 3600) + 3600;
  const minutes = walk.filter((b) => b.time >= firstHour);
  const oldHours = walkBack(minutes[0].open, firstHour - 3600, 3600, 730 * 24, 0.003 * vol);
  const firstDay = bucket(oldHours[0].time, 86400) + 86400;
  const hours = [...oldHours.filter((b) => b.time >= firstDay), ...aggregate(minutes, '1h')];
  const oldDays = walkBack(hours[0].open, firstDay - 86400, 86400, 20 * 365, 0.012 * vol);
  return { minutes, hours, days: [...oldDays, ...aggregate(hours, '1d')] };
}
