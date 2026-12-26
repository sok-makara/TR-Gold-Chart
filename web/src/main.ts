import { createApp } from 'vue';
import App from './App.vue';
import Login from './Login.vue';
import { startSync } from './sync';
import './style.css';

async function start() {
  const me: { required: boolean; user: string | null } = await fetch('/api/me')
    .then((res) => (res.ok ? res.json() : Promise.reject()))
    .catch(() => ({ required: false, user: null }));
  if (me.required && !me.user) return createApp(Login).mount('#app');
  // Load the account's settings first: the app reads them when it starts.
  if (me.required && me.user) await startSync(me.user);
  createApp(App).mount('#app');
}
void start();
