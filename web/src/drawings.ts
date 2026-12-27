// A transparent canvas over the chart: create, select, move and delete drawings.
import type { IChartApi, ISeriesApi, Logical } from 'lightweight-charts';
import type { Bar } from './indicators';
import { Anchor, Env, Painter, Pt, TOOLS } from './tools';
import type { Mark } from './ict';
import { ALERTS, NO_COLOR, SEGMENTS, Style, defaults } from './style-model';

export interface Drawing {
  id: string;
  tool: string;
  points: Anchor[];
  style?: Style;
  locked?: boolean;
  alert?: boolean;
}

export const newId = () => Math.random().toString(36).slice(2, 10);

/** Style saved with "Save as default" for new drawings of this tool. */
export function savedStyle(tool: string): Style | undefined {
  try {
    return JSON.parse(localStorage.getItem(`style:${tool}`) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}

interface Handle { p: Pt; xs: number[]; ys: number[]; square?: boolean }

interface Options {
  host: HTMLElement;
  chart: IChartApi;
  series: ISeriesApi<'Candlestick'>;
  bars: () => Bar[];
  seconds: () => number;
  list: () => Drawing[];
  tool: () => string;
  changed: (list: Drawing[]) => void;
  done: () => void;
  timeframe: () => string;
  select: (id: string) => void;
  openSettings: () => void;
  magnet: () => boolean;
  marks: () => Mark[];
  angle: () => number | null;
}

export function createDrawingLayer(o: Options) {
  const canvas = document.createElement('canvas');
  canvas.className = 'draw';
  o.host.appendChild(canvas);
  const c = canvas.getContext('2d')!;

  let draft: Drawing | null = null;
  let mouse: Pt = { x: 0, y: 0 };
  let selectedId = '';
  let drag: { from: Pt; start: Pt[]; handle: Handle | null; moved: boolean } | null = null;
  let down: Pt | null = null;
  let frame = 0;
  // Touch screens: a finger hides the spot it points at, so it moves a crosshair instead.
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  let cursor: Pt | null = null; // the crosshair while a tool is chosen
  let aim: { from: Pt; start: Pt; moved: boolean } | null = null;
  const aiming = () => coarse && !!o.tool() && TOOLS.get(o.tool())!.points !== 'free';

  // ----- converting between (time, price) and pixels -----
  const spacing = () => {
    const ts = o.chart.timeScale();
    const x0 = ts.logicalToCoordinate(0 as Logical) ?? 0;
    return { x0, step: (ts.logicalToCoordinate(1 as Logical) ?? 6) - x0 || 6 };
  };
  /** Position of a time counted in candles (works between and beyond candles). */
  const toIndex = (time: number) => {
    const bars = o.bars();
    const last = bars.length - 1;
    if (last < 0) return 0;
    if (time <= bars[0].time) return (time - bars[0].time) / o.seconds();
    if (time >= bars[last].time) return last + (time - bars[last].time) / o.seconds();
    let lo = 0;
    let hi = last;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (bars[m].time <= time) lo = m;
      else hi = m;
    }
    return lo + (time - bars[lo].time) / (bars[hi].time - bars[lo].time);
  };
  const toTime = (index: number) => {
    const bars = o.bars();
    const last = bars.length - 1;
    if (last < 0) return 0;
    if (index <= 0) return bars[0].time + index * o.seconds();
    if (index >= last) return bars[last].time + (index - last) * o.seconds();
    const i = Math.floor(index);
    return bars[i].time + (index - i) * (bars[i + 1].time - bars[i].time);
  };
  const xOf = (time: number) => {
    const { x0, step } = spacing();
    return x0 + toIndex(time) * step;
  };
  const yOf = (price: number) => o.series.priceToCoordinate(price) ?? -1000;
  // Sit on the middle of a screen pixel so 1px lines stay sharp.
  const crisp = (v: number) => Math.floor(v) + 0.5;
  const toPixel = (a: Anchor): Pt => ({ x: crisp(xOf(a.time)), y: crisp(yOf(a.price)) });
  /** Like TradingView: points sit on candles; the magnet also snaps to open, high, low or close. */
  const toAnchor = (p: Pt, free = false): Anchor => {
    const { x0, step } = spacing();
    const raw = (p.x - x0) / step;
    const index = free ? raw : Math.round(raw);
    let price = o.series.coordinateToPrice(p.y) ?? 0;
    const bar = o.bars()[index];
    if (!free && bar && o.magnet()) {
      const near = [bar.open, bar.high, bar.low, bar.close].sort((m, n) => Math.abs(yOf(m) - p.y) - Math.abs(yOf(n) - p.y))[0];
      if (Math.abs(yOf(near) - p.y) < 20) price = near;
    }
    return { time: toTime(index), price };
  };

  // ----- 0, 45 and 90 degree trendlines -----
  const lockedAngle = () =>
    draft && draft.tool === 'trend' && draft.points.length === 1 ? o.angle() : null;
  /** Where the second point goes when the angle is locked. */
  const angled = (p: Pt): Anchor => {
    const first = draft!.points[0];
    const angle = lockedAngle();
    if (angle === 0) return { time: toAnchor(p).time, price: first.price };
    const a = toPixel(first);
    if (angle === 90) return { time: first.time, price: toAnchor(p).price };
    const time = toAnchor(p).time;
    const y = a.y + (p.y > a.y ? 1 : -1) * Math.abs(xOf(time) - a.x);
    return { time, price: o.series.coordinateToPrice(y) ?? first.price };
  };
  const snap = (p: Pt): Pt => (lockedAngle() === null ? p : toPixel(angled(p)));

  const size = () => ({
    w: o.host.clientWidth - o.chart.priceScale('right').width(),
    h: o.host.clientHeight - o.chart.timeScale().height(),
  });
  const styleOf = (d: Drawing): Style => ({ ...defaults(d.tool), ...d.style });
  const shown = (d: Drawing) => !d.style?.hiddenOn?.includes(o.timeframe());
  const select = (id: string) => {
    selectedId = id;
    o.select(id);
  };
  const selected = () => o.list().find((d) => d.id === selectedId && shown(d));

  const env = (d: Drawing): Env => ({
    ...size(),
    style: styleOf(d),
    selected: d.id === selectedId,
    last: o.bars().at(-1)?.close ?? 0,
    anchors: d.points,
    bars: o.bars(),
    x: xOf,
    y: yOf,
    barsBetween: (a, b) => Math.round(toIndex(b) - toIndex(a)),
  });

  /** Breaks the line behind a label so the text sits inside it. */
  const clearBehind = (lines: string[], x: number, y: number, lh: number) => {
    const width = Math.max(...lines.map((l) => c.measureText(l).width));
    const start = x - { left: 0, center: width / 2, right: width, start: 0, end: width }[c.textAlign];
    const color = c.fillStyle;
    c.fillStyle = '#fff';
    c.fillRect(start - 4, y - 1, width + 8, lines.length * lh);
    c.fillStyle = color;
  };

  /** Where the text goes: inside a rectangle, along a line, or above other shapes. */
  const writeText = (d: Drawing, pts: Pt[], e: Env) => {
    const st = e.style;
    if (!st.text) return;
    const lines = st.text.split('\n');
    const lh = st.textSize! * 1.25;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    let left = Math.min(...xs);
    let right = Math.max(...xs);
    let top = Math.min(...ys);
    const bottom = Math.max(...ys);
    c.save();
    c.fillStyle = st.textColor ?? st.color!;
    c.font = `${st.italic ? 'italic ' : ''}${st.bold ? 'bold ' : ''}${st.textSize}px system-ui, sans-serif`;
    c.textAlign = st.hAlign!;
    c.textBaseline = 'top';
    let y: number;
    let x: number;
    if (SEGMENTS.includes(d.tool)) {
      const [a, b] = pts[0].x <= pts[1].x ? pts : [pts[1], pts[0]];
      const k = { left: 0, center: 0.5, right: 1 }[st.hAlign!];
      c.translate(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
      c.rotate(Math.atan2(b.y - a.y, b.x - a.x));
      x = 0;
      y = { top: -lines.length * lh - 4, middle: (-lines.length * lh) / 2, bottom: 6 }[st.vAlign!];
      if (st.vAlign === 'middle') {
        if (st.hAlign === 'center') clearBehind(lines, x, y, lh);
        else {
          // Beyond the end of the line, not on top of it.
          c.textAlign = st.hAlign === 'right' ? 'left' : 'right';
          x = st.hAlign === 'right' ? 6 : -6;
        }
      }
    } else {
      if (d.tool === 'hline') [left, right] = [0, e.w];
      if (d.tool === 'hray') right = e.w;
      if (d.tool === 'rect') {
        if (st.extendLeft) left = 0;
        if (st.extendRight) right = e.w;
        y = { top: top + 4, middle: (top + bottom - lines.length * lh) / 2, bottom: bottom - lines.length * lh - 4 }[st.vAlign!];
      } else {
        if (d.tool === 'hline' || d.tool === 'hray') top = pts[0].y;
        y = { top: top - lines.length * lh - 4, middle: (top + bottom - lines.length * lh) / 2, bottom: bottom + 6 }[st.vAlign!];
      }
      x = { left: left + 6, center: (left + right) / 2, right: right - 6 }[st.hAlign!];
      if (st.vAlign === 'middle' && (d.tool === 'hline' || d.tool === 'hray')) clearBehind(lines, x, y, lh);
    }
    lines.forEach((line, i) => c.fillText(line, x, y + i * lh));
    c.restore();
  };

  const paint = (d: Drawing, probe?: Pt) => {
    const tool = TOOLS.get(d.tool);
    const pts = d.points.map(toPixel);
    if (!tool || (pts.length < 2 && tool.points !== 1)) return false;
    const e = env(d);
    // Only pass what the user changed, so tools keep their own colours and widths.
    const own: Style = { ...d.style };
    if (d.tool === 'rect') Object.assign(own, { color: e.style.color, fill: e.style.fill, fillOpacity: e.style.fillOpacity });
    const painter = new Painter(c, own, NO_COLOR.includes(d.tool), probe);
    c.save();
    if (d.tool === 'highlight' && d.style?.color) c.globalAlpha *= 0.4;
    tool.draw(painter, pts, e);
    c.restore();
    writeText(d, pts, e);
    return painter.hit;
  };

  /** Round handles on the points; a rectangle also has square ones on its sides. */
  const handles = (d: Drawing): Handle[] => {
    const pts = d.points.map(toPixel);
    if (TOOLS.get(d.tool)!.points === 'free') return [];
    if (d.tool === 'rect') {
      const [a, b] = pts;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const h = (x: number, y: number, xs: number[], ys: number[], square = false) => ({ p: { x, y }, xs, ys, square });
      return [
        h(a.x, a.y, [0], [0]), h(b.x, a.y, [1], [0]), h(b.x, b.y, [1], [1]), h(a.x, b.y, [0], [1]),
        h(a.x, my, [0], [], true), h(b.x, my, [1], [], true), h(mx, a.y, [], [0], true), h(mx, b.y, [], [1], true),
      ];
    }
    if (d.tool === 'long' || d.tool === 'short') {
      const [entry, target, stop] = pts;
      return [
        { p: entry, xs: [0], ys: [0] },
        { p: { x: entry.x, y: target.y }, xs: [], ys: [1], square: true },
        { p: { x: entry.x, y: stop.y }, xs: [], ys: [2], square: true },
        { p: { x: target.x, y: entry.y }, xs: [1, 2], ys: [], square: true },
      ];
    }
    return pts.map((p, i) => ({ p, xs: [i], ys: [i] }));
  };

  const dot = (p: Pt, square = false) => {
    c.beginPath();
    const r = coarse ? 8 : 5;
    if (square) c.roundRect(p.x - r, p.y - r, r * 2, r * 2, 2);
    else c.arc(p.x, p.y, r, 0, Math.PI * 2);
    c.fillStyle = '#fff';
    c.fill();
    c.strokeStyle = '#2962ff';
    c.lineWidth = 2;
    c.stroke();
  };

  const priceTag = (price: number, color: string) => {
    c.save();
    const y = yOf(price);
    const { w, h } = size();
    if (y < 0 || y > h) return;
    c.fillStyle = color;
    c.fillRect(w, y - 10, o.chart.priceScale('right').width(), 20);
    c.fillStyle = '#fff';
    c.font = '12px system-ui, sans-serif';
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.fillText(price.toFixed(2), w + 6, y);
    c.restore();
  };

  /** While selected, show the drawing's prices on the price scale, like TradingView. */
  const axisTags = (d: Drawing) => {
    if (TOOLS.get(d.tool)!.points === 'free') return;
    const ys = d.points.map((p) => yOf(p.price));
    const { w, h } = size();
    const top = Math.max(0, Math.min(...ys));
    c.fillStyle = 'rgba(41,98,255,0.22)';
    c.fillRect(w, top, o.chart.priceScale('right').width(), Math.max(0, Math.min(h, Math.max(...ys)) - top));
    const position = d.tool === 'long' || d.tool === 'short';
    d.points.forEach((p, i) => priceTag(p.price, position ? ['#787b86', '#089981', '#f23645'][i] : (d.style?.color ?? '#2962ff')));
  };

  const paintMarks = () => {
    c.save();
    c.font = '11px system-ui, sans-serif';
    c.lineWidth = 1;
    for (const m of o.marks()) {
      const x1 = crisp(xOf(m.from));
      // Marks that are still active stop at the live candle, not at the edge of the screen.
      const x2 = crisp(xOf(m.to ?? o.bars()[o.bars().length - 1].time));
      const y1 = crisp(yOf(m.top));
      const y2 = crisp(yOf(m.bottom));
      c.strokeStyle = c.fillStyle = m.color;
      c.setLineDash(m.dashed ? [4, 3] : []);
      if (m.kind === 'slant') {
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(x2, y2);
        c.stroke();
        // Label in the middle, turned to follow the line.
        c.save();
        c.translate((x1 + x2) / 2, (y1 + y2) / 2);
        c.rotate(Math.atan2(y2 - y1, x2 - x1));
        c.font = '14px system-ui, sans-serif';
        const width = c.measureText(m.label).width;
        c.fillStyle = '#fff';
        c.fillRect(-width / 2 - 5, -9, width + 10, 18);
        c.fillStyle = m.color;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(m.label, 0, 0);
        c.restore();
        continue;
      }
      if (m.kind === 'box') {
        c.globalAlpha = m.label === 'Asia' || m.label === 'London' || m.label === 'New York' ? 0.05 : 0.16;
        c.fillRect(x1, y1, x2 - x1, y2 - y1);
        c.globalAlpha = 0.45;
        c.strokeRect(x1, y1, x2 - x1, y2 - y1);
        c.globalAlpha = 1;
        if (m.to === null) {
          // Zone name inside the right end, or just after a box that is still too narrow.
          const fits = x2 - x1 > c.measureText(m.label).width + 8;
          c.textAlign = fits ? 'right' : 'left';
          c.fillText(m.label, fits ? x2 - 4 : x2 + 4, (y1 + y2) / 2 + 4);
        } else {
          c.textAlign = 'center';
          c.fillText(m.label, (x1 + x2) / 2, y1 - 4);
        }
      } else {
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(x2, y1);
        c.stroke();
        // The label sits in line with the line: after its end if still active, otherwise in its middle.
        const width = c.measureText(m.label).width;
        const cx = m.to === null ? x2 + width / 2 + 5 : (x1 + x2) / 2;
        c.setLineDash([]);
        c.fillStyle = '#fff';
        c.fillRect(cx - width / 2 - 3, y1 - 7, width + 6, 14);
        c.fillStyle = m.color;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(m.label, cx, y1);
        c.textBaseline = 'alphabetic';
      }
    }
    c.restore();
  };

  const paintCursor = (at: Pt, w: number, h: number) => {
    c.save();
    c.strokeStyle = '#2962ff';
    c.lineWidth = 1;
    c.setLineDash([5, 4]);
    c.beginPath();
    c.moveTo(0, at.y);
    c.lineTo(w, at.y);
    c.moveTo(at.x, 0);
    c.lineTo(at.x, h);
    c.stroke();
    dot(at);
    const text = draft ? 'Drag to aim · tap to place the next point' : 'Drag to aim · tap to place';
    c.font = '12px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const width = c.measureText(text).width + 16;
    c.fillStyle = 'rgba(19,23,34,0.85)';
    c.fillRect(w / 2 - width / 2, h - 30, width, 22);
    c.fillStyle = '#fff';
    c.fillText(text, w / 2, h - 19);
    c.restore();
  };

  const render = () => {
    frame = requestAnimationFrame(render);
    const ratio = window.devicePixelRatio || 1;
    const { clientWidth: W, clientHeight: H } = o.host;
    if (canvas.width !== Math.round(W * ratio) || canvas.height !== Math.round(H * ratio)) {
      canvas.width = Math.round(W * ratio);
      canvas.height = Math.round(H * ratio);
    }
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, W, H);
    if (!o.bars().length) return;
    const { w, h } = size();
    c.save();
    c.beginPath();
    c.rect(0, 0, w, h);
    c.clip();
    paintMarks();
    o.list().filter(shown).forEach((d) => paint(d));
    if (aiming()) {
      cursor ??= { x: w / 2, y: h / 2 };
      mouse = snap(cursor);
    }
    if (draft) {
      const free = TOOLS.get(draft.tool)!.points === 'free';
      paint(free ? draft : { ...draft, points: [...draft.points, toAnchor(mouse)] });
      if (!free) draft.points.map(toPixel).forEach((p) => dot(p));
    }
    const current = selected();
    if (current) handles(current).forEach((h) => dot(h.p, h.square));
    if (aiming()) paintCursor(mouse, w, h);
    c.restore();
    if (current) axisTags(current);
    o.list().filter((d) => shown(d) && d.style?.priceLabels).forEach((d) =>
      d.points.forEach((p) => priceTag(p.price, d.style?.color ?? '#2962ff')));
  };

  // ----- double tap on a touch screen -----
  let pressed: { id: string; at: Pt } | null = null;
  let lastTap = { id: '', time: 0 };
  const tapped = (e: PointerEvent) => {
    const p = pressed;
    pressed = null;
    if (!p || e.type !== 'pointerup') return;
    const end = position(e);
    if (Math.hypot(end.x - p.at.x, end.y - p.at.y) > 10) return;
    if (lastTap.id === p.id && e.timeStamp - lastTap.time < 450) {
      lastTap = { id: '', time: 0 };
      // Wait a moment, so this tap does not also press something in the window that opens.
      setTimeout(() => {
        select(p.id);
        o.openSettings();
      }, 60);
    } else lastTap = { id: p.id, time: e.timeStamp };
  };

  // ----- mouse and touch -----
  const position = (e: MouseEvent): Pt => {
    const r = o.host.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const lock = (on: boolean) => o.chart.applyOptions({ handleScroll: !on, handleScale: !on });

  const finish = () => {
    if (!draft) return;
    const d = draft;
    d.style = savedStyle(d.tool);
    draft = null;
    o.changed([...o.list(), d]);
    select(d.id);
    o.done();
  };

  /** Long and short positions start with a target and a stop that can be dragged. */
  const place = (tool: string, p: Pt) => {
    const entry = toAnchor(p);
    if (tool !== 'long' && tool !== 'short') return [entry];
    const k = tool === 'long' ? 1 : -1;
    const x2 = p.x + 160;
    return [entry, toAnchor({ x: x2, y: p.y - 80 * k }), toAnchor({ x: x2, y: p.y + 40 * k })];
  };

  const addPoint = (p: Pt) => {
    const id = o.tool();
    const need = TOOLS.get(id)!.points;
    if (!draft || draft.tool !== id) draft = { id: newId(), tool: id, points: [] };
    if (need === 1) {
      draft.points = place(id, p);
      return finish();
    }
    draft.points.push(lockedAngle() === null ? toAnchor(p) : angled(p));
    if (typeof need === 'number' && draft.points.length >= need) finish();
  };

  const hits = (item: Drawing, p: Pt) => {
    c.save();
    c.globalAlpha = 0;
    const hit = paint(item, p);
    c.restore();
    return hit;
  };

  const pick = (p: Pt) => {
    const current = selected();
    const distance = (h: Handle) => Math.hypot(h.p.x - p.x, h.p.y - p.y);
    const near = current && handles(current).sort((m, n) => distance(m) - distance(n))[0];
    const handle = near && distance(near) < (coarse ? 24 : 10) ? near : undefined;
    if (current && handle) return { d: current, handle };
    const d = [...o.list()].reverse().find((item) => shown(item) && hits(item, p));
    return d ? { d, handle: null } : null;
  };

  const onDown = (e: PointerEvent) => {
    const p = position(e);
    const { w, h } = size();
    if (!e.isPrimary) return;
    if (e.button !== 0 || p.x > w || p.y > h || !o.bars().length) return;
    const id = o.tool();
    if (e.pointerType !== 'mouse' && aiming()) {
      o.host.setPointerCapture(e.pointerId);
      aim = { from: p, start: cursor ?? { x: w / 2, y: h / 2 }, moved: false };
      return;
    }
    mouse = down = p;
    if (id) {
      o.host.setPointerCapture(e.pointerId);
      if (TOOLS.get(id)!.points === 'free') draft = { id: newId(), tool: id, points: [toAnchor(p, true)] };
      else addPoint(snap(p));
      return;
    }
    const found = pick(p);
    select(found?.d.id ?? '');
    pressed = found && e.pointerType !== 'mouse' ? { id: found.d.id, at: p } : null;
    if (found) {
      lock(true);
      o.host.setPointerCapture(e.pointerId);
      if (!found.d.locked) drag = { from: p, start: found.d.points.map(toPixel), handle: found.handle, moved: false };
    }
  };

  const onMove = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    if (aim) {
      const p = position(e);
      const dx = p.x - aim.from.x;
      const dy = p.y - aim.from.y;
      if (!aim.moved && Math.hypot(dx, dy) < 8) return; // a shaky tap is still a tap
      aim.moved = true;
      const { w, h } = size();
      cursor = { x: Math.min(w, Math.max(0, aim.start.x + dx)), y: Math.min(h, Math.max(0, aim.start.y + dy)) };
      mouse = snap(cursor);
      return;
    }
    // A mouse also moves the crosshair on computers with a touch screen.
    if (e.pointerType === 'mouse') cursor = position(e);
    mouse = snap(position(e));
    if (draft && down && TOOLS.get(draft.tool)!.points === 'free') draft.points.push(toAnchor(mouse, true));
    const target = selected();
    if (!drag || !target) return;
    const dx = mouse.x - drag.from.x;
    const dy = mouse.y - drag.from.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    const h = drag.handle;
    target.points = drag.start.map((q, i) => {
      const moveX = !h || h.xs.includes(i);
      const moveY = !h || h.ys.includes(i);
      if (!moveX && !moveY) return target.points[i];
      return toAnchor({ x: q.x + (moveX ? dx : 0), y: q.y + (moveY ? dy : 0) });
    });
  };

  const onUp = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    tapped(e);
    if (aim) {
      const tap = !aim.moved && e.type === 'pointerup';
      aim = null;
      if (tap && cursor) addPoint(snap(cursor));
    } else if (drag) {
      if (drag.moved) o.changed([...o.list()]);
      drag = null;
    } else if (draft && down) {
      const need = TOOLS.get(draft.tool)!.points;
      if (need === 'free') finish();
      // Press, drag and release also places the next point.
      else if (need !== 'multi' && draft.points.length === 1 && Math.hypot(mouse.x - down.x, mouse.y - down.y) > 8) {
        addPoint(mouse);
      }
    }
    lock(!!o.tool());
    down = null;
  };

  const onDoubleClick = (e: MouseEvent) => {
    if (draft) return endMulti();
    const found = !o.tool() && pick(position(e));
    if (found) {
      select(found.d.id);
      o.openSettings();
    }
  };

  /** Price of a line at a time (null when the line does not reach that time). */
  const levelsAt = (d: Drawing, time: number): number[] => {
    const [a, b] = d.points;
    if (d.tool === 'hline') return [a.price];
    if (d.tool === 'hray') return time >= a.time ? [a.price] : [];
    const st = styleOf(d);
    const [first, last] = a.time <= b.time ? [a, b] : [b, a];
    if ((time < first.time && !st.extendLeft) || (time > last.time && !st.extendRight)) return [];
    if (d.tool === 'rect') return [a.price, b.price];
    const span = toIndex(last.time) - toIndex(first.time);
    if (!span) return [];
    return [first.price + ((last.price - first.price) * (toIndex(time) - toIndex(first.time))) / span];
  };

  const endMulti = () => {
    if (!draft || TOOLS.get(draft.tool)!.points !== 'multi') return;
    // A double-click adds the same spot twice: keep one.
    const pts = draft.points.map(toPixel);
    draft.points = draft.points.filter((_, i) => !i || Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) > 3);
    if (draft.points.length > 1) finish();
  };

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest?.('input, textarea, select')) return;
    if (e.key === 'Enter') endMulti();
    if (e.key === 'Escape') {
      draft = null;
      select('');
      o.done();
    }
    const current = selected();
    if ((e.key === 'Delete' || e.key === 'Backspace') && current && !current.locked) {
      o.changed(o.list().filter((d) => d.id !== current.id));
      select('');
    }
  };

  o.host.addEventListener('pointerdown', onDown, true);
  o.host.addEventListener('pointermove', onMove);
  o.host.addEventListener('pointerup', onUp);
  o.host.addEventListener('pointercancel', onUp);
  o.host.addEventListener('dblclick', onDoubleClick);
  window.addEventListener('keydown', onKey);
  frame = requestAnimationFrame(render);

  return {
    /** Call when the chosen tool changes. */
    toolChanged() {
      draft = null;
      cursor = null;
      aim = null;
      if (o.tool()) select('');
      lock(!!o.tool());
    },
    reset() {
      draft = null;
      select('');
      drag = null;
    },
    /** Turns a line to 0, 45 or 90 degrees. The first point and the length on screen stay. */
    turn(id: string, degrees: number) {
      const d = o.list().find((item) => item.id === id);
      if (!d || d.locked || d.points.length !== 2) return;
      const [a, b] = d.points.map(toPixel);
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const right = b.x < a.x ? -1 : 1;
      const down = b.y > a.y ? 1 : -1;
      const [first, second] = d.points;
      let next = second;
      if (degrees === 0) next = { time: toAnchor({ x: a.x + right * length, y: a.y }, false).time, price: first.price };
      else if (degrees === 90) next = { time: first.time, price: o.series.coordinateToPrice(a.y + down * length) ?? second.price };
      else {
        const time = toAnchor({ x: a.x + (right * length) / Math.SQRT2, y: a.y }).time;
        const y = a.y + down * Math.abs(xOf(time) - a.x);
        next = { time, price: o.series.coordinateToPrice(y) ?? second.price };
      }
      o.changed(o.list().map((item) => (item.id === id ? { ...item, points: [first, next] } : item)));
    },
    /** Drawings with an alert that the price has just crossed. */
    crossed(before: number, now: number, time: number) {
      return o.list().filter((d) =>
        d.alert && ALERTS.includes(d.tool) &&
        levelsAt(d, time).some((level) => (before - level) * (now - level) <= 0 && before !== now));
    },
    destroy() {
      cancelAnimationFrame(frame);
      o.host.removeEventListener('pointerdown', onDown, true);
      o.host.removeEventListener('pointermove', onMove);
      o.host.removeEventListener('pointerup', onUp);
      o.host.removeEventListener('pointercancel', onUp);
      o.host.removeEventListener('dblclick', onDoubleClick);
      window.removeEventListener('keydown', onKey);
      canvas.remove();
    },
  };
}
