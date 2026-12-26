<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Chart from './Chart.vue';
import Toolbar from './Toolbar.vue';
import { Drawing, newId } from './drawings';
import { Bar, TIMEFRAMES } from './indicators';
import { ICT_OPTIONS, IctOption } from './ict';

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
const trend = ref(0);
const ictMenu = ref(false);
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

  <main>
    <Toolbar v-model="tool" v-model:magnet="magnet" @clear="drawings[symbol] = []" />
    <Chart
      :symbol="symbol"
      :timeframe="timeframe"
      :show-sma="showSma"
      :show-ema="showEma"
      :tool="tool"
      :magnet="magnet"
      :ict="ict"
      :drawings="drawings[symbol]"
      @price="bar = $event"
      @trend="trend = $event"
      @source="source = $event"
      @status="status = $event"
      @drawn="drawings[symbol] = $event"
      @tool-done="tool = ''"
    />
  </main>

  <footer class="credit">
    Charts by <a href="https://www.tradingview.com/" target="_blank" rel="noopener">TradingView</a>
    Lightweight Charts™ · Copyright (с) 2025 TradingView, Inc.
  </footer>
</template>
