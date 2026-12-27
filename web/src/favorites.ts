import { ref, watch } from 'vue';
import { TOOLS } from './tools';

/** Favorite drawing tools, shared by the computer toolbar and the phone screen. */
function load(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem('favorites') ?? 'null');
    if (Array.isArray(saved)) return saved.filter((id) => TOOLS.has(id));
  } catch {
    /* use the defaults */
  }
  return ['trend', 'hline', 'long', 'short'];
}

export const favorites = ref(load());
watch(favorites, (v) => {
  try {
    localStorage.setItem('favorites', JSON.stringify(v));
  } catch {
    /* storage is blocked */
  }
});

export function star(id: string) {
  favorites.value = favorites.value.includes(id)
    ? favorites.value.filter((f) => f !== id)
    : [...favorites.value, id];
}
