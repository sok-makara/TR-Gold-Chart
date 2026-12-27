// Every drawing tool: how many clicks it needs and how to paint it.
import type { Bar } from './indicators';
import { FIB_LEVELS, Style, rgba } from './style-model';

export interface Pt { x: number; y: number }
export interface Anchor { time: number; price: number }

export interface Env {
  w: number;
  h: number;
  anchors: Anchor[];
  bars: Bar[];
  x: (time: number) => number;
  y: (price: number) => number;
  barsBetween: (a: number, b: number) => number;
  style: Style;
  selected: boolean;
  /** newest close, for open profit and loss */
  last: number;
}

export interface Tool {
  id: string;
  name: string;
  /** number of clicks, 'free' = hold and draw, 'multi' = click many, double-click to end */
  points: number | 'free' | 'multi';
  key?: string;
  draw: (g: Painter, p: Pt[], e: Env) => void;
}

const COLOR = '#2962ff';
const UP = '#089981';
const DOWN = '#f23645';

const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k });
const mid = (a: Pt, b: Pt): Pt => mul(add(a, b), 0.5);
const lerp = (a: Pt, b: Pt, k: number): Pt => add(a, mul(sub(b, a), k));
const len = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const angle = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x);
const FAR = 20000;
/** A point far along the direction a -> b. */
const far = (a: Pt, b: Pt): Pt => {
  const d = len(a, b) || 1;
  return add(a, mul(sub(b, a), FAR / d));
};

const DASHES = [[], [8, 6], [2, 4]];

/** Paints on the canvas and also remembers outlines, so clicks can find a drawing. */
export class Painter {
  hit = false;
  constructor(private c: CanvasRenderingContext2D, private style: Style, private keepColors: boolean, private mouse?: Pt) {}

  private paintColor(color: string) {
    return this.style.color && !this.keepColors && color !== 'transparent' ? this.style.color : color;
  }

  private finish(path: Path2D, color: string, width: number, fill?: string, dash?: number) {
    const c = this.c;
    const s = this.style;
    if (fill) {
      // Solid fills (arrow heads) follow the line colour; see-through fills follow the background.
      if (!fill.startsWith('rgba')) c.fillStyle = this.paintColor(fill);
      else if (this.keepColors) c.fillStyle = fill;
      else c.fillStyle = rgba(s.fill ?? '#2962ff', s.fillOpacity ?? 0.1);
      if (s.fillOn !== false || !fill.startsWith('rgba')) c.fill(path);
    }
    c.strokeStyle = this.paintColor(color);
    c.lineWidth = s.width ?? width;
    c.lineJoin = c.lineCap = 'round';
    c.setLineDash(DASHES[dash ?? s.dash ?? 0]);
    if (color !== 'transparent') c.stroke(path);
    c.setLineDash([]);
    if (this.mouse && !this.hit) {
      const r = window.devicePixelRatio || 1;
      c.lineWidth = Math.max(c.lineWidth, window.matchMedia('(pointer: coarse)').matches ? 30 : 12);
      this.hit =
        c.isPointInStroke(path, this.mouse.x * r, this.mouse.y * r) ||
        (!!fill && c.isPointInPath(path, this.mouse.x * r, this.mouse.y * r));
    }
  }

  /** A shaded band (fib levels). */
  band(x1: number, y1: number, x2: number, y2: number, fill: string) {
    const c = this.c;
    const p = new Path2D();
    p.rect(x1, Math.min(y1, y2), x2 - x1, Math.abs(y2 - y1));
    c.fillStyle = fill;
    c.fill(p);
    const r = window.devicePixelRatio || 1;
    if (this.mouse && !this.hit) this.hit = c.isPointInPath(p, this.mouse.x * r, this.mouse.y * r);
  }

  /** A text label to the left of a point, ending at it. */
  labelLeft(s: string, x: number, y: number, color: string) {
    const c = this.c;
    c.save();
    c.fillStyle = this.paintColor(color);
    c.font = '13px system-ui, sans-serif';
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    c.fillText(s, x - 8, y);
    c.restore();
  }

  /** A filled, rounded information label centred on (x, y). */
  pill(lines: string[], x: number, y: number, fill: string) {
    const c = this.c;
    c.save();
    c.font = '600 12px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const w = Math.max(...lines.map((l) => c.measureText(l).width)) + 16;
    const h = lines.length * 16 + 8;
    c.beginPath();
    c.roundRect(x - w / 2, y - h / 2, w, h, 6);
    c.fillStyle = fill;
    c.fill();
    c.strokeStyle = '#fff';
    c.lineWidth = 1.5;
    c.stroke();
    c.fillStyle = '#fff';
    lines.forEach((l, i) => c.fillText(l, x, y - h / 2 + 12 + i * 16));
    c.restore();
  }

  /** A line with its own look (the rectangle's middle line). */
  extra(a: Pt, b: Pt, color: string, width: number, dash: number) {
    const c = this.c;
    c.strokeStyle = color;
    c.lineWidth = width;
    c.setLineDash(DASHES[dash]);
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
    c.stroke();
    c.setLineDash([]);
  }

  line(a: Pt, b: Pt, color = COLOR, width = 1) {
    const p = new Path2D();
    p.moveTo(a.x, a.y);
    p.lineTo(b.x, b.y);
    this.finish(p, color, width);
  }

  poly(pts: Pt[], color = COLOR, width = 1, fill?: string, close = false) {
    const p = new Path2D();
    pts.forEach((q, i) => (i ? p.lineTo(q.x, q.y) : p.moveTo(q.x, q.y)));
    if (close) p.closePath();
    this.finish(p, color, width, fill);
  }

  area(pts: Pt[], color = COLOR) {
    this.poly(pts, color, 1.5, 'rgba(41,98,255,0.10)', true);
  }

  arc(c: Pt, r: number, from = 0, to = Math.PI * 2, color = COLOR, fill?: string) {
    const p = new Path2D();
    p.arc(c.x, c.y, Math.max(r, 0), from, to);
    this.finish(p, color, 1, fill);
  }

  curve(path: Path2D, fill?: string) {
    this.finish(path, COLOR, 1, fill);
  }

  text(s: string, at: Pt, color = COLOR) {
    this.c.fillStyle = this.paintColor(color);
    this.c.font = '11px system-ui, sans-serif';
    this.c.fillText(s, at.x + 4, at.y - 4);
  }
}

const arrowHead = (g: Painter, a: Pt, b: Pt, size = 11) => {
  const t = angle(a, b);
  const side = (d: number) => ({ x: b.x - size * Math.cos(t + d), y: b.y - size * Math.sin(t + d) });
  g.poly([b, side(0.45), side(-0.45)], COLOR, 1.5, COLOR, true);
};

const price = (n: number) => n.toFixed(2);
const RETRACE = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const COLORS = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#2962ff', '#9c27b0', '#e91e63'];
const tint = (i: number) => COLORS[i % COLORS.length];

/** Two parallel-ish edges with a shaded area and a dashed middle. */
const channel = (g: Painter, a: Pt, b: Pt, c: Pt, d: Pt) => {
  g.poly([a, b, d, c], 'transparent', 1, 'rgba(41,98,255,0.10)', true);
  g.line(a, b);
  g.line(c, d);
  g.line(mid(a, c), mid(b, d), 'rgba(41,98,255,0.4)', 1);
};

const fork = (g: Painter, origin: Pt, through: Pt, b: Pt, c: Pt) => {
  const dir = sub(through, origin);
  g.line(b, c);
  g.line(origin, far(origin, through), DOWN);
  g.line(b, far(b, add(b, dir)));
  g.line(c, far(c, add(c, dir)));
};

const levels = (g: Painter, x1: number, x2: number, list: number[], at: (l: number) => number, e: Env) => {
  list.forEach((l, i) => {
    const value = at(l);
    const y = e.y(value);
    g.line({ x: x1, y }, { x: x2, y }, tint(i), 1.2);
    g.text(`${l} (${price(value)})`, { x: x1, y }, tint(i));
  });
};

const gann = (g: Painter, a: Pt, b: Pt, arcs: boolean) => {
  [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1].forEach((l, i) => {
    const q = lerp(a, b, l);
    g.line({ x: q.x, y: a.y }, { x: q.x, y: b.y }, tint(i), 1);
    g.line({ x: a.x, y: q.y }, { x: b.x, y: q.y }, tint(i), 1);
  });
  if (!arcs) return;
  g.line(a, b);
  g.line({ x: a.x, y: b.y }, { x: b.x, y: a.y });
  [0.25, 0.5, 0.75, 1].forEach((l, i) => {
    const p = new Path2D();
    const sx = b.x >= a.x ? 0 : Math.PI;
    const sy = b.y >= a.y ? Math.PI / 2 : -Math.PI / 2;
    const turn = (b.x >= a.x) !== (b.y >= a.y);
    p.ellipse(a.x, a.y, Math.abs(b.x - a.x) * l, Math.abs(b.y - a.y) * l, 0, sx, sy, turn);
    g.curve(p);
    g.text(String(l), lerp(a, b, l), tint(i));
  });
};

const money = (n: number, digits = 2) =>
  n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Clean boxes; the numbers appear only while the position is selected. */
const position = (long: boolean) => (g: Painter, p: Pt[], e: Env) => {
  const [entry, target, stop] = p;
  if (!stop) return;
  const [a, t, s] = e.anchors;
  const x2 = target.x;
  const box = (y: number, fill: string) =>
    g.band(entry.x, entry.y, x2, y, fill);
  box(target.y, 'rgba(8,153,129,0.18)');
  box(stop.y, 'rgba(242,54,69,0.18)');
  g.extra(entry, { x: x2, y: entry.y }, '#787b86', 1, 0);
  if (!e.selected) return;

  const dir = long ? 1 : -1;
  const gain = dir * (t.price - a.price);
  const loss = dir * (a.price - s.price);
  const account = e.style.account!;
  const qty = loss > 0 ? (account * e.style.risk!) / 100 / loss : 0;
  const open = dir * (e.last - a.price);
  const cx = (entry.x + x2) / 2;
  const line = (name: string, diff: number, total: number) =>
    `${name}: ${money(diff, 3)} (${money((diff / a.price) * 100, 3)}%) ${money(diff * 100, 1)}, Amount: ${money(total)}`;
  // Labels sit outside the box, on the side of their own price.
  g.pill([line('Target', gain, account + qty * gain)], cx, target.y + (target.y < entry.y ? -22 : 22), UP);
  g.pill([line('Stop', loss, account - qty * loss)], cx, stop.y + (stop.y > entry.y ? 22 : -22), DOWN);
  g.pill(
    [`Open PnL: ${money(open, 3)}, Qty: ${money(qty)}`, `Risk/reward ratio: ${loss > 0 ? money(gain / loss) : '-'}`],
    cx, entry.y + (target.y > entry.y ? 32 : -32), open >= 0 ? UP : DOWN,
  );
};

const markArrow = (up: boolean) => (g: Painter, [a]: Pt[]) => {
  const k = up ? 1 : -1;
  const shape = [[0, 0], [9, 11], [4, 11], [4, 24], [-4, 24], [-4, 11], [-9, 11]];
  const color = up ? UP : DOWN;
  g.poly(shape.map(([x, y]) => ({ x: a.x + x, y: a.y + y * k })), color, 1, color, true);
};

const t = (id: string, name: string, points: Tool['points'], draw: Tool['draw'], key?: string): Tool => ({
  id, name, points, draw, key,
});

/** Left and right edge of a rectangle, including "extend". */
function rectSides(a: Pt, b: Pt, e: Env): [number, number] {
  return [e.style.extendLeft ? 0 : Math.min(a.x, b.x), e.style.extendRight ? e.w : Math.max(a.x, b.x)];
}

/** Trendline, ray, extended line, info line and arrow share their options. */
function segment(g: Painter, [a, b]: Pt[], e: Env) {
  const st = e.style;
  const [first, last] = a.x <= b.x ? [a, b] : [b, a];
  const from = st.extendLeft ? far(last, first) : first;
  const to = st.extendRight ? far(first, last) : last;
  g.line(from, to);
  if (st.leftArrow) arrowHead(g, b, a);
  if (st.rightArrow) arrowHead(g, a, b);
  if (st.middlePoint) g.arc(mid(a, b), 4, 0, Math.PI * 2, COLOR, '#fff');
  if (st.stats) {
    const [p, q] = e.anchors;
    const d = q.price - p.price;
    const deg = (-angle(a, b) * 180) / Math.PI;
    g.text(`${price(d)} (${((d / p.price) * 100).toFixed(2)}%), ${e.barsBetween(p.time, q.time)} bars, ${deg.toFixed(1)}°`,
      { x: b.x, y: b.y + 20 });
  }
}

export const GROUPS: { name: string; icon: string; sections: { title: string; tools: Tool[] }[] }[] = [
  {
    name: 'Lines', icon: '╱', sections: [
      { title: 'Lines', tools: [
        t('trend', 'Trendline', 2, segment, 'Alt+T'),
        t('ray', 'Ray', 2, segment),
        t('info', 'Info line', 2, segment),
        t('extended', 'Extended line', 2, segment),
        t('angle', 'Trend angle', 2, (g, [a, b]) => {
          g.line(a, b);
          g.line(a, { x: a.x + 60, y: a.y }, COLOR, 1);
          const r = angle(a, b);
          g.arc(a, 30, Math.min(r, 0), Math.max(r, 0));
          g.text(`${((-r * 180) / Math.PI).toFixed(1)}°`, { x: a.x + 34, y: a.y + 14 });
        }),
        t('hline', 'Horizontal line', 1, (g, [a], e) => {
          g.line({ x: 0, y: a.y }, { x: e.w, y: a.y });
          g.text(price(e.anchors[0].price), { x: e.w - 60, y: a.y });
        }, 'Alt+H'),
        t('hray', 'Horizontal ray', 1, (g, [a], e) => g.line(a, { x: e.w, y: a.y }), 'Alt+J'),
        t('vline', 'Vertical line', 1, (g, [a], e) => g.line({ x: a.x, y: 0 }, { x: a.x, y: e.h }), 'Alt+V'),
        t('cross', 'Crossline', 1, (g, [a], e) => {
          g.line({ x: 0, y: a.y }, { x: e.w, y: a.y });
          g.line({ x: a.x, y: 0 }, { x: a.x, y: e.h });
        }, 'Alt+C'),
      ] },
      { title: 'Channels', tools: [
        t('channel', 'Parallel channel', 3, (g, [a, b, c]) => {
          if (!c) return g.line(a, b);
          const k = (c.x - a.x) / (b.x - a.x || 1);
          const off = { x: 0, y: c.y - (a.y + (b.y - a.y) * k) };
          channel(g, a, b, add(a, off), add(b, off));
        }),
        t('regression', 'Regression trend', 2, (g, [a, b], e) => {
          const [from, to] = [e.anchors[0].time, e.anchors[1].time].sort((m, n) => m - n);
          const data = e.bars.filter((bar) => bar.time >= from && bar.time <= to);
          if (data.length < 2) return g.line(a, b);
          const n = data.length;
          const mx = (n - 1) / 2;
          const my = data.reduce((s, d) => s + d.close, 0) / n;
          let top = 0;
          let bottom = 0;
          data.forEach((d, i) => { top += (i - mx) * (d.close - my); bottom += (i - mx) ** 2; });
          const m = top / bottom;
          const sd = Math.sqrt(data.reduce((s, d, i) => s + (d.close - my - m * (i - mx)) ** 2, 0) / n);
          const at = (i: number, k: number) => ({ x: e.x(data[i].time), y: e.y(my + m * (i - mx) + k * sd) });
          channel(g, at(0, 2), at(n - 1, 2), at(0, -2), at(n - 1, -2));
        }),
        t('flat', 'Flat top/bottom', 3, (g, [a, b, c]) => {
          if (!c) return g.line(a, b);
          channel(g, a, b, { x: a.x, y: c.y }, { x: b.x, y: c.y });
        }),
        t('disjoint', 'Disjoint channel', 3, (g, [a, b, c]) => {
          if (!c) return g.line(a, b);
          channel(g, a, b, { x: a.x, y: c.y + b.y - a.y }, { x: b.x, y: c.y });
        }),
      ] },
      { title: 'Pitchforks', tools: [
        t('fork', 'Pitchfork', 3, (g, [a, b, c]) => (c ? fork(g, a, mid(b, c), b, c) : g.line(a, b))),
        t('schiff', 'Schiff pitchfork', 3, (g, [a, b, c]) =>
          c ? (g.line(a, b), fork(g, { x: a.x, y: (a.y + b.y) / 2 }, mid(b, c), b, c)) : g.line(a, b)),
        t('mschiff', 'Modified Schiff pitchfork', 3, (g, [a, b, c]) =>
          c ? (g.line(a, b), fork(g, mid(a, b), mid(b, c), b, c)) : g.line(a, b)),
        t('inside', 'Inside pitchfork', 3, (g, [a, b, c]) => {
          if (!c) return g.line(a, b);
          const m = mid(b, c);
          g.line(a, b);
          fork(g, m, add(m, sub(c, mid(a, b))), b, c);
        }),
      ] },
    ],
  },
  {
    name: 'Fibonacci and Gann', icon: '≡', sections: [
      { title: 'Fibonacci', tools: [
        t('fib', 'Fib retracement', 2, (g, [a, b], e) => {
          const [p, q] = e.anchors;
          const x1 = Math.min(a.x, b.x);
          const x2 = Math.max(a.x, b.x);
          const list = (e.style.levels ?? FIB_LEVELS).filter((l) => l.on).sort((m, n) => m.value - n.value);
          const at = (v: number) => q.price + (p.price - q.price) * v;
          list.forEach((l, i) => {
            if (i && l.fill !== 'transparent') g.band(x1, e.y(at(list[i - 1].value)), x2, e.y(at(l.value)), l.fill);
          });
          g.extra(a, b, '#808080', 2, 1);
          list.forEach((l) => {
            const y = e.y(at(l.value));
            g.line({ x: x1, y }, { x: x2, y }, l.color, 2);
            g.labelLeft(`${l.value} (${money(at(l.value), 3)})`, x1, y, l.color);
          });
        }, 'Alt+F'),
        t('fibext', 'Trend-based fib extension', 3, (g, p, e) => {
          g.poly(p, '#787b86', 1);
          if (p.length < 3) return;
          const [a, b, c] = e.anchors;
          levels(g, p[2].x, p[2].x + Math.abs(p[1].x - p[0].x), [0, 0.618, 1, 1.618, 2.618], (l) => c.price + (b.price - a.price) * l, e);
        }),
        t('fibchannel', 'Fib channel', 3, (g, [a, b, c]) => {
          if (!c) return g.line(a, b);
          const k = (c.x - a.x) / (b.x - a.x || 1);
          const off = c.y - (a.y + (b.y - a.y) * k);
          [0, 0.382, 0.618, 1, 1.618, 2.618].forEach((l, i) => {
            const d = { x: 0, y: off * l };
            g.line(add(a, d), add(b, d), tint(i));
            g.text(String(l), add(a, d), tint(i));
          });
        }),
        t('fibtime', 'Fib time zone', 2, (g, [a, b], e) => {
          g.line(a, b, '#787b86', 1);
          [0, 1, 2, 3, 5, 8, 13, 21, 34, 55].forEach((n, i) => {
            const x = a.x + (b.x - a.x) * n;
            g.line({ x, y: 0 }, { x, y: e.h }, tint(i), 1);
            g.text(String(n), { x, y: e.h - 4 }, tint(i));
          });
        }),
        t('fibfan', 'Fib speed resistance fan', 2, (g, [a, b]) => {
          [0, 0.382, 0.5, 0.618, 1].forEach((l, i) => {
            g.line(a, far(a, { x: b.x, y: a.y + (b.y - a.y) * l }), tint(i), 1.2);
            if (l < 1) g.line(a, far(a, { x: a.x + (b.x - a.x) * l, y: b.y }), tint(i), 1.2);
          });
          g.poly([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], '#787b86', 1, undefined, true);
        }),
        t('fibtrendtime', 'Trend-based fib time', 3, (g, p, e) => {
          g.poly(p, '#787b86', 1);
          if (p.length < 3) return;
          [0, 0.382, 0.618, 1, 1.618, 2.618].forEach((l, i) => {
            const x = p[2].x + (p[1].x - p[0].x) * l;
            g.line({ x, y: 0 }, { x, y: e.h }, tint(i), 1);
            g.text(String(l), { x, y: e.h - 4 }, tint(i));
          });
        }),
        t('fibcircles', 'Fib circles', 2, (g, [a, b]) => {
          g.line(a, b, '#787b86', 1);
          [0.382, 0.618, 1, 1.618, 2.618].forEach((l, i) => {
            g.arc(a, len(a, b) * l, 0, Math.PI * 2, tint(i));
            g.text(String(l), { x: a.x, y: a.y - len(a, b) * l }, tint(i));
          });
        }),
        t('fibspiral', 'Fib spiral', 2, (g, [a, b]) => {
          const r0 = len(a, b);
          const start = angle(a, b);
          const grow = Math.log(1.618) / (Math.PI / 2);
          const pts: Pt[] = [];
          for (let k = -4 * Math.PI; k <= 4 * Math.PI; k += 0.1) {
            const r = r0 * Math.exp(grow * k);
            pts.push({ x: a.x + r * Math.cos(start + k), y: a.y + r * Math.sin(start + k) });
          }
          g.line(a, b, '#787b86', 1);
          g.poly(pts);
        }),
        t('fibarcs', 'Fib speed resistance arcs', 2, (g, [a, b]) => {
          g.line(a, b, '#787b86', 1);
          const from = a.y > b.y ? 0 : Math.PI;
          [0.382, 0.5, 0.618, 1].forEach((l, i) => g.arc(b, len(a, b) * l, from, from + Math.PI, tint(i)));
        }),
        t('fibwedge', 'Fib wedge', 3, (g, [a, b, c]) => {
          g.line(a, b);
          if (!c) return;
          const from = angle(a, b);
          let turn = angle(a, c) - from;
          turn = Math.atan2(Math.sin(turn), Math.cos(turn));
          const to = from + turn;
          g.line(a, add(a, { x: len(a, b) * Math.cos(to), y: len(a, b) * Math.sin(to) }));
          RETRACE.slice(1).forEach((l, i) =>
            g.arc(a, len(a, b) * l, Math.min(from, to), Math.max(from, to), tint(i + 1)));
        }),
        t('pitchfan', 'Pitchfan', 3, (g, [a, b, c]) => {
          if (!c) return g.line(a, b);
          g.line(b, c, '#787b86', 1);
          [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1].forEach((l, i) => g.line(a, far(a, lerp(b, c, l)), tint(i), 1.2));
        }),
      ] },
      { title: 'Gann', tools: [
        t('gannbox', 'Gann box', 2, (g, [a, b]) => gann(g, a, b, false)),
        t('gannfixed', 'Gann square fixed', 2, (g, [a, b]) => {
          const side = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
          gann(g, a, { x: a.x + side * Math.sign(b.x - a.x || 1), y: a.y + side * Math.sign(b.y - a.y || 1) }, true);
        }),
        t('gannsquare', 'Gann square', 2, (g, [a, b]) => gann(g, a, b, true)),
        t('gannfan', 'Gann fan', 2, (g, [a, b]) => {
          const d = sub(b, a);
          [[1, 8], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [8, 1]].forEach(([tx, py], i) => {
            const to = { x: a.x + d.x / Math.max(py / tx, 1), y: a.y + d.y / Math.max(tx / py, 1) };
            g.line(a, far(a, to), tint(i), 1.2);
            g.text(`${tx}x${py}`, to, tint(i));
          });
        }),
      ] },
    ],
  },
  {
    name: 'Forecasting', icon: '⇅', sections: [
      { title: 'Forecasting', tools: [
        t('long', 'Long position', 1, position(true)),
        t('short', 'Short position', 1, position(false)),
      ] },
    ],
  },
  {
    name: 'Brushes, arrows, shapes', icon: '▭', sections: [
      { title: 'Brushes', tools: [
        t('brush', 'Brush', 'free', (g, p) => g.poly(p, COLOR, 2)),
        t('highlight', 'Highlighter', 'free', (g, p) => g.poly(p, 'rgba(255,193,7,0.4)', 16)),
      ] },
      { title: 'Arrows', tools: [
        t('arrowmarker', 'Arrow marker', 2, (g, [a, b]) => {
          const d = len(a, b) || 1;
          const u = mul(sub(b, a), 1 / d);
          const n = { x: -u.y, y: u.x };
          const neck = sub(b, mul(u, Math.min(22, d)));
          g.poly([a, add(neck, mul(n, 6)), add(neck, mul(n, 14)), b, sub(neck, mul(n, 14)), sub(neck, mul(n, 6))],
            COLOR, 1, COLOR, true);
        }),
        t('arrow', 'Arrow', 2, segment),
        t('markup', 'Arrow mark up', 1, markArrow(true)),
        t('markdown', 'Arrow mark down', 1, markArrow(false)),
      ] },
      { title: 'Shapes', tools: [
        t('rect', 'Rectangle', 2, (g, [a, b], e) => {
          const [l, r] = rectSides(a, b, e);
          g.poly([{ x: l, y: a.y }, { x: r, y: a.y }, { x: r, y: b.y }, { x: l, y: b.y }],
            '#2962ff', 1, 'rgba(41,98,255,0.2)', true);
          const st = e.style;
          if (st.middle) {
            const y = (a.y + b.y) / 2;
            g.extra({ x: l, y }, { x: r, y }, st.middleColor!, st.middleWidth!, st.middleDash!);
          }
        }, 'Alt+Shift+R'),
        t('rotrect', 'Rotated rectangle', 3, (g, [a, b, c]) => {
          if (!c) return g.line(a, b);
          const d = len(a, b) || 1;
          const n = { x: -(b.y - a.y) / d, y: (b.x - a.x) / d };
          const off = mul(n, (c.x - a.x) * n.x + (c.y - a.y) * n.y);
          g.area([a, b, add(b, off), add(a, off)]);
        }),
        t('path', 'Path', 'multi', (g, p) => {
          g.poly(p);
          if (p.length > 1) arrowHead(g, p[p.length - 2], p[p.length - 1]);
        }),
        t('circle', 'Circle', 2, (g, [a, b]) => g.arc(a, len(a, b), 0, Math.PI * 2, COLOR, 'rgba(41,98,255,0.10)')),
        t('ellipse', 'Ellipse', 2, (g, [a, b]) => {
          const c = mid(a, b);
          const p = new Path2D();
          p.ellipse(c.x, c.y, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
          g.curve(p, 'rgba(41,98,255,0.10)');
        }),
        t('polyline', 'Polyline', 'multi', (g, p) => g.area(p)),
        t('triangle', 'Triangle', 3, (g, p) => g.area(p)),
        t('arc', 'Arc', 3, (g, [a, b, c]) => {
          if (!c) return g.line(a, b);
          const p = new Path2D();
          const k = sub(mul(c, 2), mid(a, b));
          p.moveTo(a.x, a.y);
          p.quadraticCurveTo(k.x, k.y, b.x, b.y);
          p.closePath();
          g.curve(p, 'rgba(41,98,255,0.10)');
        }),
        t('curve', 'Curve', 3, (g, [a, b, c]) => {
          if (!c) return g.line(a, b);
          const p = new Path2D();
          const k = sub(mul(c, 2), mid(a, b));
          p.moveTo(a.x, a.y);
          p.quadraticCurveTo(k.x, k.y, b.x, b.y);
          g.curve(p);
        }),
        t('dcurve', 'Double curve', 4, (g, [a, b, c, d]) => {
          if (!c) return g.line(a, b);
          const p = new Path2D();
          const second = d ?? c;
          p.moveTo(a.x, a.y);
          p.bezierCurveTo(c.x, c.y, second.x, second.y, b.x, b.y);
          g.curve(p);
        }),
      ] },
    ],
  },
];

export const TOOLS = new Map(
  GROUPS.flatMap((g) => g.sections.flatMap((s) => s.tools)).map((tool) => [tool.id, tool]),
);
