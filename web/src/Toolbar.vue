<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { GROUPS, TOOLS } from './tools';

const tool = defineModel<string>({ required: true });
const magnet = defineModel<boolean>('magnet', { required: true });
const angle = defineModel<number | null>('angle', { required: true });
defineEmits<{ clear: [] }>();

const open = ref(-1);
function load(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem('favorites') ?? 'null');
    if (Array.isArray(saved)) return saved.filter((id) => TOOLS.has(id));
  } catch {
    /* use the defaults */
  }
  return ['trend', 'hline', 'long', 'short'];
}
const favorites = ref(load());
watch(favorites, (v) => {
  try {
    localStorage.setItem('favorites', JSON.stringify(v));
  } catch {
    /* storage is blocked */
  }
});

function star(id: string) {
  favorites.value = favorites.value.includes(id)
    ? favorites.value.filter((f) => f !== id)
    : [...favorites.value, id];
}
function choose(id: string) {
  angle.value = null;
  tool.value = id;
  open.value = -1;
}
function chooseAngle(value: number) {
  choose('trend');
  angle.value = value;
}
function onKey(e: KeyboardEvent) {
  if (!e.altKey) return;
  for (const t of TOOLS.values()) {
    const parts = t.key?.split('+');
    if (parts && e.code === `Key${parts.at(-1)}` && e.shiftKey === parts.includes('Shift')) {
      e.preventDefault();
      choose(t.id);
    }
  }
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <aside class="toolbar">
    <button :class="{ on: !tool }" title="Cursor (Esc)" @click="choose('')">↖</button>
    <button
      v-for="(group, i) in GROUPS"
      :key="group.name"
      :class="{ on: open === i }"
      :title="group.name"
      @click="open = open === i ? -1 : i"
    >
      {{ group.icon }}
    </button>
    <button
      v-for="a in [0, 45, 90]"
      :key="a"
      class="angle"
      :class="{ on: angle === a }"
      :title="`Trendline locked at ${a} degrees`"
      @click="chooseAngle(a)"
    >
      {{ a }}°
    </button>
    <button :class="{ on: magnet }" title="Magnet: snap to open, high, low, close" @click="magnet = !magnet">🧲</button>
    <button title="Remove all drawings" @click="$emit('clear')">🗑</button>

    <div v-if="open >= 0" class="menu">
      <template v-for="section in GROUPS[open].sections" :key="section.title">
        <h4>{{ section.title }}</h4>
        <div v-for="t in section.tools" :key="t.id" class="item" :class="{ on: tool === t.id }">
          <button class="name" @click="choose(t.id)">
            <span>{{ t.name }}</span><small>{{ t.key }}</small>
          </button>
          <button class="star" :aria-label="`Favorite ${t.name}`" @click="star(t.id)">
            {{ favorites.includes(t.id) ? '★' : '☆' }}
          </button>
        </div>
      </template>
    </div>
  </aside>
  <div v-if="favorites.length" class="favorites">
    <button v-for="id in favorites" :key="id" :class="{ on: tool === id }" @click="choose(id)">
      {{ TOOLS.get(id)!.name }}
    </button>
  </div>
</template>
