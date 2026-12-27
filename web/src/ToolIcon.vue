<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { Painter, Pt, TOOLS } from './tools';
import { defaults } from './style-model';

// The icon is a tiny picture made by the tool itself, so every tool has one.
const props = defineProps<{ tool: string }>();
const canvas = ref<HTMLCanvasElement>();

function draw() {
  const c = canvas.value!.getContext('2d')!;
  const tool = TOOLS.get(props.tool)!;
  const ratio = window.devicePixelRatio || 1;
  canvas.value!.width = 48 * ratio;
  canvas.value!.height = 32 * ratio;
  c.scale(ratio * 0.5, ratio * 0.5); // drawn on a 96 x 64 board
  const shape: Pt[] = [{ x: 16, y: 52 }, { x: 80, y: 14 }, { x: 72, y: 54 }, { x: 36, y: 10 }, { x: 88, y: 36 }, { x: 8, y: 20 }, { x: 50, y: 58 }];
  let count = typeof tool.points === 'number' ? tool.points : tool.points === 'multi' ? 4 : 0;
  let points = shape.slice(0, count || 1);
  if (tool.points === 'free') points = [{ x: 12, y: 46 }, { x: 28, y: 22 }, { x: 44, y: 38 }, { x: 60, y: 18 }, { x: 84, y: 30 }];
  if (count === 1) points = [{ x: 48, y: 32 }];
  if (props.tool === 'long' || props.tool === 'short') {
    const up = props.tool === 'long' ? 1 : -1;
    points = [{ x: 20, y: 32 }, { x: 76, y: 32 - 22 * up }, { x: 76, y: 32 + 14 * up }];
  }
  const style = { color: '#e0e0e0', textColor: '#e0e0e0', width: props.tool === 'highlight' ? 12 : 3, fill: '#888888', fillOpacity: 0.25 };
  const anchors = points.map((p) => ({ time: p.x * 60, price: 100 - p.y }));
  try {
    tool.draw(new Painter(c, style, false), points, {
      w: 96, h: 64, style: { ...defaults(props.tool), ...style }, selected: false, last: 50, anchors, bars: [],
      x: (time: number) => time / 60, y: (price: number) => 100 - price, barsBetween: () => 10,
    });
  } catch {
    /* a tool that needs real candles keeps only the dots below */
  }
  if (tool.points !== 'free') {
    c.fillStyle = '#2a2a2a';
    c.strokeStyle = '#e0e0e0';
    c.lineWidth = 3;
    for (const p of points) {
      c.beginPath();
      c.arc(p.x, p.y, 5, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
  }
}
onMounted(draw);
watch(() => props.tool, draw);
</script>

<template>
  <canvas ref="canvas" style="width: 48px; height: 32px" aria-hidden="true"></canvas>
</template>
