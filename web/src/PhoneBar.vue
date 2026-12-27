<script setup lang="ts">
import { computed, ref } from 'vue';
import ToolIcon from './ToolIcon.vue';
import { GROUPS, TOOLS } from './tools';
import { favorites, star } from './favorites';
import { TIMEFRAMES } from './indicators';
import { ICT_OPTIONS, IctOption } from './ict';
import { account, logout } from './sync';

const symbol = defineModel<string>('symbol', { required: true });
const timeframe = defineModel<string>('timeframe', { required: true });
const showSma = defineModel<boolean>('showSma', { required: true });
const showEma = defineModel<boolean>('showEma', { required: true });
const ict = defineModel<IctOption[]>('ict', { required: true });
const tool = defineModel<string>('tool', { required: true });
const angle = defineModel<number | null>('angle', { required: true });
const magnet = defineModel<boolean>('magnet', { required: true });
const props = defineProps<{ symbols: { id: string; name: string }[]; canUndo: boolean; canRedo: boolean }>();
defineEmits<{ undo: []; redo: []; clear: [] }>();

const sheet = ref<'' | 'chart' | 'draw' | 'indicators' | 'more'>('');
const titles = { chart: 'Chart', draw: 'Drawings', indicators: 'Indicators', more: 'More' };
const showFavorites = ref(true);
const search = ref('');
const tab = ref('Lines');
const sections = GROUPS.flatMap((g) => g.sections);
const tabs = ['Favorites', ...sections.map((s) => s.title)];
const list = computed(() => {
  const text = search.value.trim().toLowerCase();
  if (text) return [...TOOLS.values()].filter((t) => t.name.toLowerCase().includes(text));
  if (tab.value === 'Favorites') return favorites.value.map((id) => TOOLS.get(id)!);
  return sections.find((s) => s.title === tab.value)!.tools;
});
const name = computed(() => props.symbols.find((s) => s.id === symbol.value)!.name);

function open(next: typeof sheet.value) {
  search.value = '';
  sheet.value = next;
}
function choose(id: string, locked: number | null = null) {
  tool.value = id;
  angle.value = locked;
  sheet.value = '';
}
</script>

<template>
  <div class="phone">
    <div v-if="showFavorites && favorites.length" class="pfav">
      <button v-for="id in favorites" :key="id" :class="{ on: tool === id }" :aria-label="TOOLS.get(id)!.name" @click="choose(tool === id ? '' : id)">
        <ToolIcon :tool="id" />
      </button>
    </div>

    <div class="pfloat">
      <button aria-label="Undo" :disabled="!canUndo" @click="$emit('undo')">↶</button>
      <button v-if="canRedo" aria-label="Redo" @click="$emit('redo')">↷</button>
      <button v-if="tool" aria-label="Stop drawing" @click="choose('')">✕</button>
    </div>

    <nav class="pbar">
      <button class="pill psymbol" @click="open('chart')"><b>{{ symbol }}</b> {{ timeframe }}</button>
      <div class="pill">
        <button aria-label="Drawings" :class="{ on: tool }" @click="open('draw')">✎</button>
        <button aria-label="Indicators" @click="open('indicators')"><i>ƒx</i></button>
        <button aria-label="More" @click="open('more')">•••</button>
      </div>
    </nav>

    <template v-if="sheet">
      <div class="shade" @click="sheet = ''"></div>
      <section class="sheet" :class="sheet" role="dialog" :aria-label="titles[sheet]">
        <header>
          <strong>{{ titles[sheet] }}</strong>
          <button aria-label="Close" @click="sheet = ''">✕</button>
        </header>

        <template v-if="sheet === 'chart'">
          <h4>Symbol · {{ name }}</h4>
          <div class="tiles">
            <button v-for="s in symbols" :key="s.id" :class="{ on: symbol === s.id }" @click="symbol = s.id">{{ s.name }}</button>
          </div>
          <h4>Interval</h4>
          <div class="tiles">
            <button v-for="tf in TIMEFRAMES" :key="tf" :class="{ on: timeframe === tf }" @click="timeframe = tf; sheet = ''">{{ tf }}</button>
          </div>
        </template>

        <template v-else-if="sheet === 'draw'">
          <input v-model="search" type="search" placeholder="Search" />
          <div v-if="!search" class="tabs">
            <button v-for="t in tabs" :key="t" :class="{ on: tab === t }" @click="tab = t">{{ t }}</button>
          </div>
          <div class="grid">
            <div v-for="t in list" :key="t.id" class="tile">
              <button :class="{ on: tool === t.id && angle === null }" @click="choose(t.id)">
                <ToolIcon :tool="t.id" /><span>{{ t.name }}</span>
              </button>
              <button class="star" :aria-label="`Favorite ${t.name}`" @click="star(t.id)">{{ favorites.includes(t.id) ? '★' : '☆' }}</button>
            </div>
            <template v-if="!search && tab === 'Lines'">
              <div v-for="a in [0, 45, 90]" :key="a" class="tile">
                <button :class="{ on: angle === a }" @click="choose('trend', a)"><b>{{ a }}°</b><span>Line at {{ a }}°</span></button>
              </div>
            </template>
          </div>
        </template>

        <template v-else-if="sheet === 'indicators'">
          <label class="line"><input v-model="showSma" type="checkbox" /> SMA 20</label>
          <label class="line"><input v-model="showEma" type="checkbox" /> EMA 50</label>
          <h4>ICT</h4>
          <label v-for="(label, id) in ICT_OPTIONS" :key="id" class="line">
            <input v-model="ict" type="checkbox" :value="id" /> {{ label }}
          </label>
        </template>

        <template v-else>
          <label class="line"><input v-model="magnet" type="checkbox" /> Magnet: snap to candle prices</label>
          <label class="line"><input v-model="showFavorites" type="checkbox" /> Show favorite tools on the chart</label>
          <button class="line" @click="$emit('clear'); sheet = ''">🗑 Remove all drawings (Undo brings them back)</button>
          <button v-if="account.user" class="line" @click="logout">Log out ({{ account.user }})</button>
        </template>
      </section>
    </template>
  </div>
</template>
