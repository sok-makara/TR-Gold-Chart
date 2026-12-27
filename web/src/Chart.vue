<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  IChartApi,
  ISeriesApi,
  LineSeries,
  UTCTimestamp,
  createChart,
} from 'lightweight-charts';
import { Bar, ema, periodStart, sma } from './indicators';
import { Drawing, createDrawingLayer, newId } from './drawings';
import DrawingBar from './DrawingBar.vue';
import { IctOption, Mark, Trend, analyze, divergence } from './ict';

const props = defineProps<{
  symbol: string;
  timeframe: string;
  showSma: boolean;
  showEma: boolean;
  tool: string;
  drawings: Drawing[];
  magnet: boolean;
  angle: number | null;
  ict: IctOption[];
}>();
const emit = defineEmits<{
  price: [bar: Bar | null];
  source: [name: string];
  status: [text: string];
  drawn: [list: Drawing[]];
  toolDone: [];
  undo: [];
  redo: [];
  trend: [value: Trend];
}>();

const el = ref<HTMLDivElement>();
const selectedId = ref('');
const settings = ref(false);
const message = ref('');
const selected = computed(() =>
  props.drawings.find((d) => d.id === selectedId.value && (settings.value || !d.style?.hiddenOn?.includes(props.timeframe))),
);

function update(next: Drawing) {
  emit('drawn', props.drawings.map((d) => (d.id === next.id ? next : d)));
}
function remove(id: string) {
  emit('drawn', props.drawings.filter((d) => d.id !== id));
}
function add(d: Drawing) {
  emit('drawn', [...props.drawings, d]);
  selectedId.value = d.id;
}
function reorder(id: string, front: boolean) {
  const item = props.drawings.find((d) => d.id === id)!;
  const rest = props.drawings.filter((d) => d.id !== id);
  emit('drawn', front ? [...rest, item] : [item, ...rest]);
}

let copied: { symbol: string; drawing: Drawing } | null = null;

/** A copy placed a little below and to the right, so it does not hide the original. */
function paste(source: Drawing, from: string) {
  const d: Drawing = JSON.parse(JSON.stringify(source));
  d.id = newId();
  d.locked = false;
  d.alert = false;
  // Gold and silver prices are far apart, so move a drawing from the other chart near the current price.
  const last = bars.at(-1)?.close;
  const move = from !== props.symbol && last !== undefined ? last - d.points[0].price : 0;
  d.points = d.points.map((p) => {
    const price = p.price + move;
    const y = candles.priceToCoordinate(price);
    const lower = y === null ? null : candles.coordinateToPrice(y + 24);
    return { ...p, time: p.time && p.time + SECONDS[props.timeframe] * 5, price: lower ?? price };
  });
  add(d);
}

/** Ctrl (or Cmd on Mac) + Z, Y, C, V, D. */
function shortcuts(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  if ((e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, select')) return;
  if (e.code === 'KeyZ' && !e.shiftKey) emit('undo');
  else if (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey)) emit('redo');
  else if (e.code === 'KeyC' && selected.value) copied = { symbol: props.symbol, drawing: JSON.parse(JSON.stringify(selected.value)) };
  else if (e.code === 'KeyV' && copied) paste(copied.drawing, copied.symbol);
  else if (e.code === 'KeyD' && selected.value) paste(selected.value, props.symbol);
  else return;
  e.preventDefault();
}
onMounted(() => window.addEventListener('keydown', shortcuts));
onBeforeUnmount(() => window.removeEventListener('keydown', shortcuts));

/** Alerts fire once, and only while this page is open. */
function checkAlerts(before: number, now: number, time: number) {
  const hit = layer.crossed(before, now, time);
  if (!hit.length) return;
  message.value = `${props.symbol} crossed your ${hit[0].style?.text || 'drawing'} at ${now.toFixed(2)}`;
  if ('Notification' in window && Notification.permission === 'granted') new Notification(message.value);
  const ids = hit.map((d) => d.id);
  emit('drawn', props.drawings.map((d) => (ids.includes(d.id) ? { ...d, alert: false } : d)));
}
let chart: IChartApi;
let candles: ISeriesApi<'Candlestick'>;
let smaLine: ISeriesApi<'Line'>;
let emaLine: ISeriesApi<'Line'>;
let bars: Bar[] = [];
let layer: ReturnType<typeof createDrawingLayer>;
const SECONDS: Record<string, number> = {
  '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '45m': 2700, '1h': 3600, '2h': 7200,
  '3h': 10800, '4h': 14400, '1d': 86400, '1w': 604800, '1M': 2629800, '1y': 31557600,
};
let stream: EventSource | undefined;
let request = 0;
let loadingOlder = false;
let noOlder = false;

const asChart = <T extends { time: number }>(d: T) => ({ ...d, time: d.time as UTCTimestamp });

let marks: Mark[] = [];
let silver: Bar[] = []; // compared with gold for divergence
let silverTimer: number | undefined;

async function loadSilver() {
  const id = request;
  if (props.symbol !== 'XAUUSD' || !props.ict.includes('smt')) return;
  try {
    const res = await fetch(`/api/candles?symbol=XAGUSD&timeframe=${props.timeframe}&limit=1000`);
    if (!res.ok) return;
    const body: { candles: Bar[] } = await res.json();
    if (id !== request) return;
    silver = body.candles;
    drawIndicators();
  } catch {
    /* try again at the next refresh */
  }
}

function drawIndicators() {
  const result = analyze(bars, props.ict, SECONDS[props.timeframe]);
  marks = result.marks;
  if (props.symbol === 'XAUUSD' && props.ict.includes('smt')) marks.push(...divergence(bars, silver));
  emit('trend', result.trend);
  smaLine.setData(props.showSma ? sma(bars, 20).map(asChart) : []);
  emaLine.setData(props.showEma ? ema(bars, 50).map(asChart) : []);
}

async function load() {
  const id = ++request; // ignore answers that arrive after the user switched again
  stream?.close();
  bars = [];
  silver = [];
  loadingOlder = false;
  noOlder = false;
  layer.reset();
  candles.setData([]);
  drawIndicators();
  emit('price', null);
  emit('status', 'Loading');
  try {
    const res = await fetch(`/api/candles?symbol=${props.symbol}&timeframe=${props.timeframe}`);
    if (!res.ok) throw new Error(`API error ${res.status}`);
    const body: { source: string; candles: Bar[] } = await res.json();
    if (id !== request) return;
    bars = body.candles;
    candles.setData(bars.map(asChart));
    drawIndicators();
    chart.timeScale().scrollToRealTime();
    emit('source', body.source);
    emit('price', bars.at(-1) ?? null);
    connect();
    void loadSilver();
  } catch (e) {
    if (id === request) emit('status', `Cannot load data. Is the API running? (${(e as Error).message})`);
  }
}

/** Called when the user scrolls near the oldest candle. */
async function loadOlder() {
  if (loadingOlder || noOlder || !bars.length) return;
  loadingOlder = true;
  const id = request;
  try {
    const res = await fetch(
      `/api/candles?symbol=${props.symbol}&timeframe=${props.timeframe}&limit=1000&before=${bars[0].time}`,
    );
    if (!res.ok) return;
    const body: { candles: Bar[] } = await res.json();
    if (id !== request) return;
    const older = body.candles.filter((b) => b.time < bars[0].time);
    if (!older.length) {
      noOlder = true;
      return;
    }
    bars = [...older, ...bars];
    candles.setData(bars.map(asChart));
    drawIndicators();
  } catch {
    /* try again on the next scroll */
  } finally {
    if (id === request) loadingOlder = false;
  }
}

function connect() {
  stream = new EventSource(`/api/stream?symbol=${props.symbol}`);
  stream.onopen = () => emit('status', 'Connected');
  stream.onerror = () => emit('status', 'Reconnecting');
  stream.onmessage = (event) => {
    const { price, time } = JSON.parse(event.data) as { price: number; time: number };
    const start = periodStart(time, props.timeframe);
    let bar = bars.at(-1);
    if (bar && start < bar.time) return;
    if (bar) checkAlerts(bar.close, price, time);
    if (bar && bar.time === start) {
      bar.high = Math.max(bar.high, price);
      bar.low = Math.min(bar.low, price);
      bar.close = price;
    } else {
      bar = { time: start, open: price, high: price, low: price, close: price };
      bars.push(bar);
    }
    candles.update(asChart(bar));
    drawIndicators();
    emit('price', { ...bar });
  };
}

onMounted(() => {
  chart = createChart(el.value!, {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: '#ffffff' },
      textColor: '#131722',
      fontSize: window.matchMedia('(max-width: 700px), (max-height: 500px)').matches ? 11 : 12,
      // The TradingView credit required by the license is shown in the footer (App.vue).
      attributionLogo: false,
    },
    grid: { vertLines: { color: '#f0f3fa' }, horzLines: { color: '#f0f3fa' } },
    timeScale: { timeVisible: true },
    // The crosshair follows the pointer exactly instead of jumping to a price or line.
    crosshair: { mode: CrosshairMode.Normal },
  });
  candles = chart.addSeries(CandlestickSeries, {
    upColor: '#26a69a',
    downColor: '#ef5350',
    wickUpColor: '#26a69a',
    wickDownColor: '#ef5350',
    borderVisible: false,
  });
  const line = { lineWidth: 1 as const, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
  smaLine = chart.addSeries(LineSeries, { ...line, color: '#4c8dff' });
  emaLine = chart.addSeries(LineSeries, { ...line, color: '#d46cf0' });
  chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
    if (range && range.from < 50) void loadOlder();
  });
  layer = createDrawingLayer({
    host: el.value!,
    chart,
    series: candles,
    bars: () => bars,
    seconds: () => SECONDS[props.timeframe],
    list: () => props.drawings,
    tool: () => props.tool,
    changed: (list) => emit('drawn', list),
    done: () => emit('toolDone'),
    timeframe: () => props.timeframe,
    select: (id) => {
      if (id !== selectedId.value) settings.value = false;
      selectedId.value = id;
    },
    openSettings: () => (settings.value = true),
    magnet: () => props.magnet,
    marks: () => marks,
    angle: () => props.angle,
  });
  void load();
  silverTimer = window.setInterval(() => void loadSilver(), 30_000);
});

onBeforeUnmount(() => {
  request++;
  stream?.close();
  window.clearInterval(silverTimer);
  layer.destroy();
  chart.remove();
});

watch(() => [props.symbol, props.timeframe], load);
watch(() => [props.showSma, props.showEma, props.ict.join()], () => {
  drawIndicators();
  void loadSilver();
});
watch(() => props.tool, () => layer.toolChanged());
</script>

<template>
  <div class="chart-wrap">
    <div ref="el" class="chart" :class="{ drawing: tool }"></div>
    <img class="logo" src="/logo.png" alt="TR XAUUSD" />
    <DrawingBar
      v-if="selected"
      :key="selected.id"
      v-model:settings="settings"
      :drawing="selected"
      @update="update"
      @remove="remove"
      @clone="add"
      @reorder="reorder"
      @angle="layer.turn(selected!.id, $event)"
    />
    <div v-if="message" class="toast" role="alert">
      {{ message }} <button @click="message = ''">✕</button>
    </div>
  </div>
</template>
