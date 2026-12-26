// A simple, rule-based version of common ICT ideas. These are our own rules, not TradingView's or LuxAlgo's.
import type { Bar } from './indicators';

export const ICT_OPTIONS = {
  mss: 'Last MSS (bullish and bearish)',
  fvg: 'Last FVG (bullish and bearish)',
  qm: 'Last QM (Quasimodo level)',
  cisd: 'Last CISD (change in state of delivery)',
  bos: 'Last BOS (break of structure)',
  smt: 'SMC divergence, gold vs silver (gold chart)',
  ifvg: 'Last IFVG',
  ob: 'Last order block',
  liquidity: 'Equal highs/lows (liquidity)',
  daily: 'Previous day high/low',
  sessions: 'Sessions (Asia, London, New York)',
};
export type IctOption = keyof typeof ICT_OPTIONS;

export interface Mark {
  /** 'slant' goes from (from, top) to (to, bottom) */
  kind: 'line' | 'box' | 'slant';
  from: number;
  /** null = continues to the right edge */
  to: number | null;
  top: number;
  bottom: number;
  color: string;
  label: string;
  dashed?: boolean;
}

const UP = '#089981';
const DOWN = '#f23645';
const SWING = 3; // candles needed on each side of a swing point
/** Only the newest bullish and the newest bearish mark of a list. */
const latest = <T extends Mark>(list: T[], isBull: (m: T) => boolean): T[] =>
  [list.filter(isBull).at(-1), list.filter((m) => !isBull(m)).at(-1)].filter((m): m is T => !!m);

// Session hours in Cambodia time (UTC+7), as minutes after midnight.
const SESSIONS = [
  { label: 'Asia', from: 7 * 60, to: 11 * 60, color: '#787b86' },
  { label: 'London', from: 13 * 60, to: 16 * 60, color: '#2962ff' },
  { label: 'New York', from: 19.5 * 60, to: 24 * 60, color: '#ff9800' },
];

/** 1 = uptrend, -1 = downtrend, 0 = no structure break yet. */
export type Trend = -1 | 0 | 1;

export function analyze(bars: Bar[], on: IctOption[], seconds: number): { marks: Mark[]; trend: Trend } {
  if (bars.length < SWING * 2 + 3) return { marks: [], trend: 0 };
  const has = (o: IctOption) => on.includes(o);
  const atr = bars.slice(-200).reduce((s, b) => s + b.high - b.low, 0) / Math.min(bars.length, 200);

  const structure: Mark[] = [];
  let blocks: (Mark & { bull: boolean })[] = [];
  let gaps: (Mark & { bull: boolean; inverted: boolean })[] = [];
  const liquidity: (Mark & { high: boolean })[] = [];
  let swingHigh: number | null = null;
  let swingLow: number | null = null;
  let prevHigh: number | null = null;
  let prevLow: number | null = null;
  let trend: Trend = 0;
  // Alternating swing highs and lows, used to find the QM pattern.
  const pivots: { i: number; high: boolean; price: number }[] = [];
  const qms: (Mark & { bull: boolean; stop: number })[] = [];
  const cisds: Mark[] = [];
  // CISD waits for a close through the open where the last push started.
  const waiting: { bull: { level: number; time: number } | null; bear: { level: number; time: number } | null } = { bull: null, bear: null };
  const addPivot = (i: number, high: boolean) => {
    const price = high ? bars[i].high : bars[i].low;
    const last = pivots[pivots.length - 1];
    if (last?.high !== high) pivots.push({ i, high, price });
    else if (high ? price > last.price : price < last.price) Object.assign(last, { i, price });
    // Start of the run of same-colour candles that made this swing.
    const against = (b: Bar) => (high ? b.close > b.open : b.close < b.open);
    let k = i;
    if (!against(bars[k]) && k > 0) k--;
    if (!against(bars[k])) return;
    while (k > 0 && against(bars[k - 1])) k--;
    waiting[high ? 'bear' : 'bull'] = { level: bars[k].open, time: bars[k].time };
  };

  // The newest candle is still forming, so signals use closed candles only.
  for (let i = 2; i < bars.length - 1; i++) {
    const bar = bars[i];

    // A swing is confirmed SWING candles after it happened.
    const p = i - SWING;
    if (p >= SWING) {
      const around = bars.slice(p - SWING, i + 1);
      if (around.every((b) => b.high <= bars[p].high)) {
        if (prevHigh !== null && Math.abs(bars[prevHigh].high - bars[p].high) < atr * 0.15) {
          liquidity.push({ kind: 'line', high: true, from: bars[prevHigh].time, to: null, top: bars[p].high, bottom: bars[p].high, color: DOWN, label: 'EQH (BSL)', dashed: true });
        }
        swingHigh = prevHigh = p;
        addPivot(p, true);
      }
      if (around.every((b) => b.low >= bars[p].low)) {
        if (prevLow !== null && Math.abs(bars[prevLow].low - bars[p].low) < atr * 0.15) {
          liquidity.push({ kind: 'line', high: false, from: bars[prevLow].time, to: null, top: bars[p].low, bottom: bars[p].low, color: UP, label: 'EQL (SSL)', dashed: true });
        }
        swingLow = prevLow = p;
        addPivot(p, false);
      }
    }

    for (const side of ['bull', 'bear'] as const) {
      const w = waiting[side];
      const up = side === 'bull';
      if (!w || (up ? bar.close <= w.level : bar.close >= w.level)) continue;
      cisds.push({ kind: 'line', from: w.time, to: bar.time, top: w.level, bottom: w.level, color: up ? UP : DOWN, label: 'CISD' });
      waiting[side] = null;
    }

    // QM: left shoulder, pullback, higher head, then a close past the pullback (mirrored for bullish).
    if (pivots.length >= 3) {
      const [shoulder, neck, head] = pivots.slice(-3);
      const bearish = shoulder.high && head.price > shoulder.price && bar.close < neck.price;
      const bullish = !shoulder.high && head.price < shoulder.price && bar.close > neck.price;
      const from = bars[shoulder.i].time;
      if ((bearish || bullish) && !qms.some((q) => q.from === from)) {
        // The level sits on the candle body of the left shoulder, not on the wick.
        const near = bars.slice(Math.max(0, shoulder.i - 2), shoulder.i + 3);
        const level = shoulder.high
          ? Math.max(...near.map((b) => Math.max(b.open, b.close)))
          : Math.min(...near.map((b) => Math.min(b.open, b.close)));
        qms.push({ kind: 'line', bull: bullish, stop: head.price, from, to: null, top: level, bottom: level, color: bullish ? UP : DOWN, label: 'QM' });
      }
    }
    // A QM level is finished when price closes beyond its head.
    for (const q of qms) {
      if (q.to === null && (q.bull ? bar.close < q.stop : bar.close > q.stop)) q.to = bar.time;
    }

    // Break of structure (same direction) or market structure shift (direction changes).
    for (const bull of [true, false]) {
      const s = bull ? swingHigh : swingLow;
      if (s === null) continue;
      const level = bull ? bars[s].high : bars[s].low;
      if (bull ? bar.close <= level : bar.close >= level) continue;
      const dir = bull ? 1 : -1;
      structure.push({ kind: 'line', from: bars[s].time, to: bar.time, top: level, bottom: level, color: bull ? UP : DOWN, label: trend === -dir ? 'MSS' : 'BOS', dashed: trend !== -dir });
      trend = dir;
      // Order block: the last opposite candle before the break.
      for (let k = i - 1; k >= s; k--) {
        const c = bars[k];
        if (bull ? c.close < c.open : c.close > c.open) {
          blocks.push({ kind: 'box', bull, from: c.time, to: null, top: c.high, bottom: c.low, color: bull ? '#2962ff' : DOWN, label: bull ? '+OB' : '-OB' });
          break;
        }
      }
      if (bull) swingHigh = null;
      else swingLow = null;
    }

    // An order block is used up when price closes through it.
    blocks = blocks.filter((b) => (b.bull ? bar.close >= b.bottom : bar.close <= b.top));

    // A gap closed through flips into an inverse gap (IFVG); closed through again, it is gone.
    gaps = gaps.filter((g) => {
      const through = g.bull !== g.inverted ? bar.close < g.bottom : bar.close > g.top;
      if (!through) return true;
      if (g.inverted) return false;
      Object.assign(g, { inverted: true, label: 'IFVG', color: '#ff9800' });
      return true;
    });
    const first = bars[i - 2];
    const min = atr * 0.25;
    if (bar.low - first.high > min) {
      gaps.push({ kind: 'box', bull: true, inverted: false, from: bars[i - 1].time, to: null, top: bar.low, bottom: first.high, color: UP, label: 'FVG' });
    }
    if (first.low - bar.high > min) {
      gaps.push({ kind: 'box', bull: false, inverted: false, from: bars[i - 1].time, to: null, top: first.low, bottom: bar.high, color: DOWN, label: 'FVG' });
    }

    // Liquidity is taken when price trades past it.
    for (const l of liquidity) {
      if (l.to === null && (l.high ? bar.high > l.top : bar.low < l.top)) l.to = bar.time;
    }
  }

  const marks: Mark[] = [];
  if (has('sessions') && seconds <= 3600) marks.push(...sessionBoxes(bars.slice(-1500), seconds));
  const bull = (m: Mark) => m.color === UP;
  if (has('fvg')) marks.push(...latest(gaps.filter((g) => !g.inverted), (g) => g.bull));
  if (has('ifvg')) marks.push(...latest(gaps.filter((g) => g.inverted), (g) => g.bull));
  if (has('ob')) marks.push(...latest(blocks, (b) => b.bull));
  if (has('mss')) marks.push(...latest(structure.filter((m) => m.label === 'MSS'), bull));
  if (has('qm')) marks.push(...latest(qms.filter((q) => q.to === null), (q) => q.bull));
  if (has('cisd')) marks.push(...latest(cisds, bull));
  if (has('bos')) marks.push(...latest(structure.filter((m) => m.label === 'BOS'), bull));
  if (has('liquidity')) marks.push(...latest(liquidity.filter((l) => l.to === null), (l) => l.high));
  if (has('daily') && seconds < 86400) marks.push(...previousDay(bars));
  return { marks, trend };
}

function sessionBoxes(bars: Bar[], seconds: number): Mark[] {
  const boxes: Mark[] = [];
  let current = null as (Mark & { key: string }) | null;
  for (const b of bars) {
    const local = b.time + 7 * 3600;
    const minute = Math.floor((local % 86400) / 60);
    const s = SESSIONS.find((x) => minute + seconds / 60 > x.from && minute < x.to);
    if (!s) {
      current = null;
      continue;
    }
    const key = `${s.label}${Math.floor(local / 86400)}`;
    if (current?.key !== key) {
      current = { key, kind: 'box', from: b.time, to: b.time, top: b.high, bottom: b.low, color: s.color, label: s.label, dashed: true };
      boxes.push(current);
    } else {
      Object.assign(current, { to: b.time, top: Math.max(current.top, b.high), bottom: Math.min(current.bottom, b.low) });
    }
  }
  return boxes.slice(-9);
}

function previousDay(bars: Bar[]): Mark[] {
  const day = (t: number) => Math.floor(t / 86400);
  const today = day(bars[bars.length - 1].time);
  const before = bars.filter((b) => day(b.time) < today);
  if (!before.length) return [];
  const last = day(before[before.length - 1].time);
  const rows = before.filter((b) => day(b.time) === last);
  const start = bars.find((b) => day(b.time) === today)!.time;
  const line = (price: number, label: string): Mark => ({ kind: 'line', from: start, to: null, top: price, bottom: price, color: '#131722', label });
  return [line(Math.max(...rows.map((b) => b.high)), 'PDH'), line(Math.min(...rows.map((b) => b.low)), 'PDL')];
}

/**
 * Divergence between two related markets (usually called SMT): between two swing points,
 * one makes a new high (or low) and the other does not. Marks are drawn on `bars`.
 */
export function divergence(bars: Bar[], other: Bar[]): Mark[] {
  if (bars.length < SWING * 2 + 3 || !other.length) return [];
  const index = new Map(other.map((b, i) => [b.time, i]));
  const marks: Mark[] = [];
  for (const high of [true, false]) {
    const price = (b: Bar) => (high ? b.high : b.low);
    const beyond = (a: number, b: number) => (high ? a > b : a < b);
    const swings: number[] = [];
    // The newest candle is still forming, so it cannot confirm a swing.
    for (let i = SWING; i < bars.length - 1 - SWING; i++) {
      const around = bars.slice(i - SWING, i + SWING + 1);
      if (around.every((b) => !beyond(price(b), price(bars[i])))) swings.push(i);
    }
    // The other market's high/low within a few candles of the same moment.
    const extreme = (i: number) => {
      const at = index.get(bars[i].time);
      if (at === undefined) return null;
      const near = other.slice(Math.max(0, at - SWING), at + SWING + 1).map(price);
      return high ? Math.max(...near) : Math.min(...near);
    };
    // Newest first: keep only the latest divergence on this side.
    for (let n = swings.length - 1; n > 0; n--) {
      const [a, b] = [swings[n - 1], swings[n]];
      if (b - a > 60 || b - a <= SWING) continue;
      const [x, y] = [extreme(a), extreme(b)];
      if (x === null || y === null) continue;
      if (beyond(price(bars[b]), price(bars[a])) === beyond(y, x)) continue;
      marks.push({ kind: 'slant', from: bars[a].time, to: bars[b].time, top: price(bars[a]), bottom: price(bars[b]), color: '#131722', label: 'SMC' });
      break;
    }
  }
  return marks;
}
