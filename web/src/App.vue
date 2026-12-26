<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Chart from './Chart.vue';
import Toolbar from './Toolbar.vue';
import { Drawing, newId } from './drawings';
import { Bar, TIMEFRAMES } from './indicators';
import { ICT_OPTIONS, IctOption } from './ict';
import { account, logout } from './sync';

const symbols = [
  { id: 'XAUUSD', name: 'Gold' },
  { id: 'XAGUSD', name: 'Silver' },
];
const symbol = ref('XAUUSD');
const timeframe = ref('1h');
const showSma = ref(true);
const showEma = ref(false);
const tool = ref('');
const magnet = ref(false);
const angle = ref<number | null>(null); // 0, 45 or 90 for a locked trendline
watch(tool, (value) => {
  if (value !== 'trend') angle.value = null;
});
const trend = ref(0);
const ictMenu = ref(false);
// Phone layout: which bottom sheet is open, and whether the drawing tools are shown.
const sheet = ref<'' | 'symbol' | 'time' | 'indicators'>('');
const drawMode = ref(false);
function toggleDraw() {
  drawMode.value = !drawMode.value;
  sheet.value = '';
  if (!drawMode.value) tool.value = '';
}
function loadIct(): IctOption[] {
  try {
    const saved = JSON.parse(localStorage.getItem('ict4') ?? 'null');
    if (Array.isArray(saved)) return saved.filter((id) => id in ICT_OPTIONS);
  } catch {
    /* use the defaults */
  }
  return ['mss', 'bos', 'fvg', 'qm', 'cisd', 'smt'];
}
const ict = ref(loadIct());
watch(ict, (v) => {
  try {
    localStorage.setItem('ict4', JSON.stringify(v));
  } catch {
    /* storage is blocked */
  }
});
const bar = ref<Bar | null>(null);
const source = ref('');
const status = ref('Loading');

function loadDrawings(): Record<string, Drawing[]> {
  try {
    const saved = JSON.parse(localStorage.getItem('drawings') ?? '{}');
    const result: Record<string, Drawing[]> = { XAUUSD: saved.XAUUSD ?? [], XAGUSD: saved.XAGUSD ?? [] };
    // Keep price lines that were saved by the previous version.
    if (!localStorage.getItem('drawings')) {
      const old = JSON.parse(localStorage.getItem('lines') ?? '{}');
      for (const id of Object.keys(result)) {
        result[id] = (old[id] ?? []).map((price: number) => ({ tool: 'hline', points: [{ time: 0, price }] }));
      }
    }
    // Drawings from the previous version have no id yet.
    for (const list of Object.values(result)) for (const d of list) d.id ||= newId();
    return result;
  } catch {
    return { XAUUSD: [], XAGUSD: [] };
  }
}
const drawings = ref(loadDrawings());
watch(
  drawings,
  (value) => {
    try {
      localStorage.setItem('drawings', JSON.stringify(value));
    } catch {
      /* storage is blocked: drawings last until the page is closed */
    }
  },
  { deep: true },
);

// Undo and redo: one saved copy of the drawings per finished change, for each symbol.
const committed: Record<string, string> = {};
for (const [id, list] of Object.entries(drawings.value)) committed[id] = JSON.stringify(list);
const past: Record<string, string[]> = { XAUUSD: [], XAGUSD: [] };
const future: Record<string, string[]> = { XAUUSD: [], XAGUSD: [] };
function setDrawings(list: Drawing[]) {
  const id = symbol.value;
  const next = JSON.stringify(list);
  drawings.value[id] = list;
  if (next === committed[id]) return;
  past[id].push(committed[id]);
  if (past[id].length > 100) past[id].shift();
  future[id] = [];
  committed[id] = next;
}
function step(from: Record<string, string[]>, to: Record<string, string[]>) {
  const id = symbol.value;
  const saved = from[id].pop();
  if (saved === undefined) return;
  to[id].push(committed[id]);
  committed[id] = saved;
  drawings.value[id] = JSON.parse(saved);
}

const change = computed(() => {
  if (!bar.value) return 0;
  return ((bar.value.close - bar.value.open) / bar.value.open) * 100;
});
const fmt = (n: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
</script>

<template>
  <header>
    <div class="group">
      <button v-for="s in symbols" :key="s.id" :class="{ on: symbol === s.id }" @click="symbol = s.id">
        {{ s.name }}
      </button>
    </div>
    <div class="group">
      <button v-for="tf in TIMEFRAMES" :key="tf" :class="{ on: timeframe === tf }" @click="timeframe = tf">
        {{ tf }}
      </button>
    </div>
    <div class="group">
      <button :class="{ on: showSma }" @click="showSma = !showSma">SMA 20</button>
      <button :class="{ on: showEma }" @click="showEma = !showEma">EMA 50</button>
      <button :class="{ on: ict.length }" @click="ictMenu = !ictMenu">ICT ▾</button>
    </div>
    <div v-if="ictMenu" class="ict-menu">
      <label v-for="(name, id) in ICT_OPTIONS" :key="id">
        <input v-model="ict" type="checkbox" :value="id" /> {{ name }}
      </label>
    </div>
  </header>

  <div class="quote">
    <strong>{{ symbol }}</strong>
    <template v-if="bar">
      <span class="price">{{ fmt(bar.close) }}</span>
      <span :class="change >= 0 ? 'up' : 'down'">{{ change >= 0 ? '+' : '' }}{{ change.toFixed(2) }}% this candle</span>
      <span class="ohlc">O {{ fmt(bar.open) }} H {{ fmt(bar.high) }} L {{ fmt(bar.low) }} C {{ fmt(bar.close) }}</span>
    </template>
    <span v-else>No data yet</span>
    <span v-if="source === 'sample'" class="badge">SAMPLE DATA, not real prices</span>
    <span v-if="trend" class="trend" :class="trend > 0 ? 'rise' : 'fall'">
      {{ timeframe }} {{ trend > 0 ? '▲ Uptrend' : '▼ Downtrend' }}
    </span>
    <span class="status">{{ status }} · time in UTC</span>
  </div>

  <main :class="{ drawmode: drawMode }">
    <Toolbar v-model="tool" v-model:angle="angle" v-model:magnet="magnet" @clear="setDrawings([])" />
    <Chart
      :symbol="symbol"
      :timeframe="timeframe"
      :show-sma="showSma"
      :show-ema="showEma"
      :tool="tool"
      :magnet="magnet"
      :angle="angle"
      :ict="ict"
      :drawings="drawings[symbol]"
      @price="bar = $event"
      @trend="trend = $event"
      @source="source = $event"
      @status="status = $event"
      @drawn="setDrawings($event)"
      @undo="step(past, future)"
      @redo="step(future, past)"
      @tool-done="tool = ''"
    />
  </main>

  <div v-if="sheet" class="shade" @click="sheet = ''"></div>
  <div v-if="sheet" class="sheet">
    <template v-if="sheet === 'symbol'">
      <h4>Symbol</h4>
      <button v-for="s in symbols" :key="s.id" class="line" :class="{ on: symbol === s.id }" @click="symbol = s.id; sheet = ''">
        <strong>{{ s.id }}</strong><span>{{ s.name }}</span>
      </button>
    </template>
    <template v-else-if="sheet === 'time'">
      <h4>Interval</h4>
      <div class="tiles">
        <button v-for="tf in TIMEFRAMES" :key="tf" :class="{ on: timeframe === tf }" @click="timeframe = tf; sheet = ''">
          {{ tf }}
        </button>
      </div>
    </template>
    <template v-else>
      <h4>Indicators</h4>
      <label class="line"><input v-model="showSma" type="checkbox" /> SMA 20</label>
      <label class="line"><input v-model="showEma" type="checkbox" /> EMA 50</label>
      <h4>ICT</h4>
      <label v-for="(name, id) in ICT_OPTIONS" :key="id" class="line">
        <input v-model="ict" type="checkbox" :value="id" /> {{ name }}
      </label>
    </template>
  </div>

  <nav class="tabbar">
    <button @click="sheet = sheet === 'symbol' ? '' : 'symbol'"><b>{{ symbol }}</b><small>Symbol</small></button>
    <button @click="sheet = sheet === 'time' ? '' : 'time'"><b>{{ timeframe }}</b><small>Interval</small></button>
    <button @click="sheet = sheet === 'indicators' ? '' : 'indicators'"><b><i>ƒx</i></b><small>Indicators</small></button>
    <button :class="{ on: drawMode }" @click="toggleDraw"><b>✎</b><small>Draw</small></button>
  </nav>

  <footer class="credit">
    Charts by <a href="https://www.tradingview.com/" target="_blank" rel="noopener">TradingView</a>
    Lightweight Charts™ · Copyright (с) 2025 TradingView, Inc.
    <template v-if="account.user">
      · <button class="logout" @click="logout">Log out ({{ account.user }})</button>
      <span v-if="account.problem" class="down">{{ account.problem }}</span>
    </template>
  </footer>
</template>
