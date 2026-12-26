<script setup lang="ts">
const color = defineModel<string>({ required: true });
defineProps<{ opacity?: number }>();
defineEmits<{ 'update:opacity': [value: number] }>();

const COLORS = [
  '#ffffff', '#d1d4dc', '#b2b5be', '#9598a1', '#787b86', '#5d606b', '#434651', '#2a2e39', '#131722', '#000000',
  '#f23645', '#ff9800', '#ffeb3b', '#4caf50', '#089981', '#00bcd4', '#2962ff', '#673ab7', '#9c27b0', '#e91e63',
  '#fccbcd', '#ffe0b2', '#fff9c4', '#c8e6c9', '#ace5dc', '#b2ebf2', '#bbd9fb', '#d1c4e9', '#e1bee7', '#f8bbd0',
  '#f77c80', '#ffcc80', '#fff59d', '#a5d6a7', '#70ccbd', '#80deea', '#90bff9', '#b39ddb', '#ce93d8', '#f48fb1',
  '#b22833', '#f57c00', '#fbc02d', '#388e3c', '#056656', '#0097a7', '#1848cc', '#512da8', '#7b1fa2', '#c2185b',
];
</script>

<template>
  <div class="colors">
    <button v-for="c in COLORS" :key="c" :aria-label="c" :class="{ picked: c === color }" :style="{ background: c }" @click="color = c"></button>
  </div>
  <label class="custom">Custom <input type="color" :value="color" @input="color = ($event.target as HTMLInputElement).value" /></label>
  <label v-if="opacity !== undefined" class="custom">
    Opacity
    <input type="range" min="0" max="1" step="0.05" :value="opacity" @input="$emit('update:opacity', Number(($event.target as HTMLInputElement).value))" />
    {{ Math.round(opacity * 100) }}%
  </label>
</template>
