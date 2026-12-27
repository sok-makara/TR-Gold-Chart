<script setup lang="ts">
// The floating toolbar and the settings window of the selected drawing.
import { computed, ref, watch } from 'vue';
import { Drawing, newId } from './drawings';
import ColorPicker from './ColorPicker.vue';
import { TIMEFRAMES } from './indicators';
import { ALERTS, FIB_LEVELS, FILLED, FibLevel, NO_COLOR, SEGMENTS, Style, defaults } from './style-model';
import { TOOLS } from './tools';

const props = defineProps<{ drawing: Drawing }>();
const emit = defineEmits<{
  angle: [degrees: number];
  update: [d: Drawing];
  remove: [id: string];
  clone: [d: Drawing];
  reorder: [id: string, front: boolean];
}>();
const settings = defineModel<boolean>('settings', { required: true });

const s = computed<Style>(() => ({ ...defaults(props.drawing.tool), ...props.drawing.style }));
const is = (list: string[]) => list.includes(props.drawing.tool);
const isRect = computed(() => props.drawing.tool === 'rect');
const isLine = computed(() => is(SEGMENTS));

function set(patch: Style) {
  emit('update', { ...props.drawing, style: { ...props.drawing.style, ...patch } });
}

const menu = ref('');
const toggle = (name: string) => (menu.value = menu.value === name ? '' : name);
const WIDTHS = [1, 2, 3, 4];
const DASH_NAMES = ['Solid', 'Dashed', 'Dotted'];
const DASH_ICONS = ['──', '╌╌', '┈┈'];

// ----- drag the toolbar by its dots -----
const pos = ref({ x: 80, y: 46 });
function startDrag(e: PointerEvent) {
  const from = { x: e.clientX - pos.value.x, y: e.clientY - pos.value.y };
  const move = (m: PointerEvent) => (pos.value = { x: Math.max(0, m.clientX - from.x), y: Math.max(0, m.clientY - from.y) });
  const stop = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
}

function toggleAlert() {
  if (!props.drawing.alert && 'Notification' in window && Notification.permission === 'default') {
    void Notification.requestPermission();
  }
  emit('update', { ...props.drawing, alert: !props.drawing.alert });
}

function saveDefault(reset = false) {
  const { text, hiddenOn, ...look } = props.drawing.style ?? {};
  try {
    if (reset) localStorage.removeItem(`style:${props.drawing.tool}`);
    else localStorage.setItem(`style:${props.drawing.tool}`, JSON.stringify(look));
  } catch {
    /* storage is blocked */
  }
  if (reset) emit('update', { ...props.drawing, style: { text, hiddenOn } });
  menu.value = '';
}

function clone() {
  const copy: Drawing = JSON.parse(JSON.stringify(props.drawing));
  copy.id = newId();
  copy.locked = false;
  copy.points = copy.points.map((p) => ({ time: p.time, price: p.price * 1.001 }));
  emit('clone', copy);
}

// ----- settings window -----
const tab = ref('Style');
let before: Drawing | null = null;
watch(
  settings,
  (open) => {
    if (open) before = JSON.parse(JSON.stringify(props.drawing));
    menu.value = '';
  },
  { immediate: true },
);
function cancel() {
  if (before) emit('update', before);
  settings.value = false;
}

const toInput = (time: number) => new Date(time * 1000).toISOString().slice(0, 16);
function setPoint(i: number, key: 'time' | 'price', raw: string) {
  const value = key === 'time' ? Date.parse(`${raw}Z`) / 1000 : Number(raw);
  if (!raw || !Number.isFinite(value)) return;
  const points = props.drawing.points.map((p, n) => (n === i ? { ...p, [key]: value } : p));
  emit('update', { ...props.drawing, points });
}
function setVisible(tf: string, on: boolean) {
  const hidden = new Set(s.value.hiddenOn);
  if (on) hidden.delete(tf);
  else hidden.add(tf);
  if (hidden.size < TIMEFRAMES.length) set({ hiddenOn: [...hidden] });
}
function setLevel(i: number, patch: Partial<FibLevel>) {
  set({ levels: (s.value.levels ?? FIB_LEVELS).map((l, n) => (n === i ? { ...l, ...patch } : l)) });
}
const value = (e: Event) => (e.target as HTMLInputElement).value;
const checked = (e: Event) => (e.target as HTMLInputElement).checked;
</script>

<template>
  <div class="bar" :style="{ left: pos.x + 'px', top: pos.y + 'px' }">
    <span class="grip" title="Move toolbar" @pointerdown.prevent="startDrag">⠿</span>
    <button title="Templates" @click="toggle('template')">▦</button>
    <button v-if="!is(NO_COLOR)" title="Line color" @click="toggle('color')">✎<i :style="{ background: s.color }"></i></button>
    <button v-if="is(FILLED)" title="Background color" @click="toggle('fill')">◩<i :style="{ background: s.fill }"></i></button>
    <button title="Text" @click="toggle('text')">T<i :style="{ background: s.textColor ?? s.color }"></i></button>
    <button title="Line width" @click="toggle('width')">{{ s.width }}px</button>
    <button title="Line style" @click="toggle('dash')">{{ DASH_ICONS[s.dash!] }}</button>
    <button title="Settings" @click="settings = true">⚙</button>
    <button v-if="is(ALERTS)" :class="{ on: drawing.alert }" title="Alert when price crosses (while this page is open)" @click="toggleAlert">⏰</button>
    <button :class="{ on: drawing.locked }" :title="drawing.locked ? 'Unlock' : 'Lock'" @click="emit('update', { ...drawing, locked: !drawing.locked })">
      {{ drawing.locked ? '🔒' : '🔓' }}
    </button>
    <button title="Delete" @click="emit('remove', drawing.id)">🗑</button>
    <button title="More" @click="toggle('more')">⋯</button>

    <div v-if="menu" class="pop">
      <template v-if="menu === 'template'">
        <button @click="saveDefault()">Save as default style</button>
        <button @click="saveDefault(true)">Reset to original style</button>
      </template>
      <ColorPicker v-else-if="menu === 'color'" :model-value="s.color!" @update:model-value="set({ color: $event })" />
      <ColorPicker
        v-else-if="menu === 'fill'"
        :model-value="s.fill!"
        :opacity="s.fillOpacity"
        @update:model-value="set({ fill: $event, fillOn: true })"
        @update:opacity="set({ fillOpacity: $event, fillOn: true })"
      />
      <template v-else-if="menu === 'text'">
        <textarea rows="2" placeholder="Add text" :value="s.text" @input="set({ text: value($event) })"></textarea>
        <ColorPicker :model-value="s.textColor ?? s.color!" @update:model-value="set({ textColor: $event })" />
      </template>
      <template v-else-if="menu === 'width'">
        <button v-for="w in WIDTHS" :key="w" :class="{ on: s.width === w }" @click="set({ width: w }); menu = ''">{{ w }}px</button>
      </template>
      <template v-else-if="menu === 'dash'">
        <button v-for="(name, i) in DASH_NAMES" :key="name" :class="{ on: s.dash === i }" @click="set({ dash: i }); menu = ''">
          {{ DASH_ICONS[i] }} {{ name }}
        </button>
      </template>
      <template v-else>
        <button @click="clone(); menu = ''">Clone</button>
        <button @click="emit('reorder', drawing.id, true); menu = ''">Bring to front</button>
        <button @click="emit('reorder', drawing.id, false); menu = ''">Send to back</button>
      </template>
    </div>
  </div>

  <div v-if="settings" class="backdrop" @keydown.esc="cancel">
    <div class="dialog" role="dialog" :aria-label="TOOLS.get(drawing.tool)!.name">
      <header>
        <strong>{{ TOOLS.get(drawing.tool)!.name }}</strong>
        <button aria-label="Close" @click="cancel">✕</button>
      </header>
      <nav>
        <button v-for="t in ['Style', 'Text', 'Coordinates', 'Visibility']" :key="t" :class="{ active: tab === t }" @click="tab = t">{{ t }}</button>
      </nav>

      <section v-if="tab === 'Style'">
        <div v-if="!is(NO_COLOR)" class="row">
          <span>{{ isRect ? 'Border' : 'Line' }}</span>
          <input type="color" :value="s.color" @input="set({ color: value($event) })" />
          <select :value="s.width" @change="set({ width: Number(value($event)) })">
            <option v-if="!WIDTHS.includes(s.width!)" :value="s.width">{{ s.width }}px</option>
            <option v-for="w in WIDTHS" :key="w" :value="w">{{ w }}px</option>
          </select>
          <select :value="s.dash" @change="set({ dash: Number(value($event)) })">
            <option v-for="(name, i) in DASH_NAMES" :key="name" :value="i">{{ name }}</option>
          </select>
        </div>
        <div v-if="is(FILLED)" class="row">
          <label><input type="checkbox" :checked="s.fillOn" @change="set({ fillOn: checked($event) })" /> Background</label>
          <input type="color" :value="s.fill" @input="set({ fill: value($event) })" />
          <input type="range" min="0" max="1" step="0.05" aria-label="Opacity" :value="s.fillOpacity" @input="set({ fillOpacity: Number(value($event)) })" />
        </div>
        <div v-if="isRect" class="row">
          <label><input type="checkbox" :checked="s.middle" @change="set({ middle: checked($event) })" /> Middle line</label>
          <input type="color" :value="s.middleColor" @input="set({ middleColor: value($event) })" />
          <select :value="s.middleWidth" @change="set({ middleWidth: Number(value($event)) })">
            <option v-for="w in WIDTHS" :key="w" :value="w">{{ w }}px</option>
          </select>
          <select :value="s.middleDash" @change="set({ middleDash: Number(value($event)) })">
            <option v-for="(name, i) in DASH_NAMES" :key="name" :value="i">{{ name }}</option>
          </select>
        </div>
        <div v-if="isLine && drawing.points.length === 2" class="row">
          <span>Angle</span>
          <button v-for="a in [0, 45, 90]" :key="a" :disabled="drawing.locked" @click="emit('angle', a)">{{ a }}°</button>
        </div>
        <template v-if="isRect || isLine">
          <label class="row"><input type="checkbox" :checked="s.extendLeft" @change="set({ extendLeft: checked($event) })" /> Extend left</label>
          <label class="row"><input type="checkbox" :checked="s.extendRight" @change="set({ extendRight: checked($event) })" /> Extend right</label>
        </template>
        <template v-if="isLine">
          <label class="row"><input type="checkbox" :checked="s.leftArrow" @change="set({ leftArrow: checked($event) })" /> Arrow at first point</label>
          <label class="row"><input type="checkbox" :checked="s.rightArrow" @change="set({ rightArrow: checked($event) })" /> Arrow at second point</label>
          <label class="row"><input type="checkbox" :checked="s.middlePoint" @change="set({ middlePoint: checked($event) })" /> Middle point</label>
          <label class="row"><input type="checkbox" :checked="s.stats" @change="set({ stats: checked($event) })" /> Stats (change, bars, angle)</label>
        </template>
        <template v-if="is(NO_COLOR)">
          <label class="row"><span>Account size</span><input type="number" min="0" step="100" :value="s.account" @change="set({ account: Number(value($event)) })" /></label>
          <label class="row"><span>Risk %</span><input type="number" min="0" max="100" step="1" :value="s.risk" @change="set({ risk: Number(value($event)) })" /></label>
        </template>
        <template v-if="drawing.tool === 'fib'">
          <div v-for="(level, i) in s.levels" :key="i" class="row">
            <input type="checkbox" :checked="level.on" :aria-label="`Show level ${level.value}`" @change="setLevel(i, { on: checked($event) })" />
            <input type="number" step="0.001" aria-label="Level" :value="level.value" @change="setLevel(i, { value: Number(value($event)) })" />
            <input type="color" aria-label="Level color" :value="level.color" @input="setLevel(i, { color: value($event) })" />
          </div>
        </template>
        <label class="row"><input type="checkbox" :checked="s.priceLabels" @change="set({ priceLabels: checked($event) })" /> Price labels</label>
      </section>

      <section v-else-if="tab === 'Text'">
        <div class="row">
          <input type="color" aria-label="Text color" :value="s.textColor ?? s.color" @input="set({ textColor: value($event) })" />
          <select aria-label="Text size" :value="s.textSize" @change="set({ textSize: Number(value($event)) })">
            <option v-for="n in [10, 11, 12, 14, 16, 20, 24, 28, 32]" :key="n" :value="n">{{ n }}</option>
          </select>
          <button :class="{ on: s.bold }" @click="set({ bold: !s.bold })"><b>B</b></button>
          <button :class="{ on: s.italic }" @click="set({ italic: !s.italic })"><em>I</em></button>
        </div>
        <textarea rows="4" placeholder="Add text" :value="s.text" @input="set({ text: value($event) })"></textarea>
        <div class="row">
          <span>Alignment</span>
          <select aria-label="Vertical alignment" :value="s.vAlign" @change="set({ vAlign: value($event) as Style['vAlign'] })">
            <option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option>
          </select>
          <select aria-label="Horizontal alignment" :value="s.hAlign" @change="set({ hAlign: value($event) as Style['hAlign'] })">
            <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
          </select>
        </div>
      </section>

      <section v-else-if="tab === 'Coordinates'">
        <p v-if="TOOLS.get(drawing.tool)!.points === 'free'">A brush drawing has no editable points.</p>
        <template v-else>
          <div v-for="(p, i) in drawing.points" :key="i" class="row">
            <span>Point {{ i + 1 }}</span>
            <input type="number" step="0.01" aria-label="Price" :value="p.price.toFixed(2)" @change="setPoint(i, 'price', value($event))" />
            <input type="datetime-local" aria-label="Time (UTC)" :value="toInput(p.time)" @change="setPoint(i, 'time', value($event))" />
          </div>
          <small>Time is in UTC.</small>
        </template>
      </section>

      <section v-else class="grid">
        <label v-for="tf in TIMEFRAMES" :key="tf">
          <input type="checkbox" :checked="!s.hiddenOn?.includes(tf)" @change="setVisible(tf, checked($event))" /> {{ tf }}
        </label>
      </section>

      <footer>
        <button @click="saveDefault()">Save as default</button>
        <span></span>
        <button @click="cancel">Cancel</button>
        <button class="on" @click="settings = false">Ok</button>
      </footer>
    </div>
  </div>
</template>
