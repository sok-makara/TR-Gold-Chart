import { reactive } from 'vue';

/** Keeps drawings and settings in the server account, so every device shows the same ones. */
export const account = reactive({ user: '', problem: '' });

const isSetting = (key: string) => key === 'drawings' || key === 'ict4' || key === 'favorites' || key.startsWith('style:');
const settingKeys = () => Object.keys(localStorage).filter(isSetting);
let saved: Record<string, string> = {}; // what the server has
let busy = false;

function changes() {
  const out: Record<string, string> = {};
  for (const key of settingKeys()) {
    const value = localStorage.getItem(key)!;
    if (value !== saved[key]) out[key] = value;
  }
  return out;
}

async function push(keepalive = false) {
  const body = changes();
  if (busy || !Object.keys(body).length) return;
  busy = true;
  try {
    const json = JSON.stringify(body);
    const res = await fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: json,
      keepalive: keepalive && json.length < 60_000,
    });
    if (res.status === 401) return location.reload();
    if (!res.ok) throw new Error();
    Object.assign(saved, body);
    localStorage.removeItem('unsaved');
    account.problem = '';
  } catch {
    localStorage.setItem('unsaved', '1'); // send again, also after a reload
    account.problem = 'Not synced';
  } finally {
    busy = false;
  }
}

/** Reload when another device saved something newer. */
async function refresh() {
  if (Object.keys(changes()).length) return void push();
  try {
    const res = await fetch('/api/state');
    if (!res.ok) return;
    const remote: Record<string, string> = await res.json();
    if (!Object.keys(changes()).length && Object.entries(remote).some(([k, v]) => saved[k] !== v)) location.reload();
  } catch {
    /* offline: try the next time */
  }
}

/** Call once, before the app reads its settings. */
export async function startSync(user: string) {
  // Never copy one person's drawings into another person's account on a shared browser.
  const owner = localStorage.getItem('owner');
  if (owner && owner !== user) clearSettings();
  localStorage.setItem('owner', user);
  account.user = user;

  const res = await fetch('/api/state').catch(() => null);
  if (!res?.ok) {
    // Do not save anything: it could overwrite the newer copy on the server.
    account.problem = 'Sync is off. Refresh to try again.';
    return;
  }
  saved = await res.json();
  const keepLocal = localStorage.getItem('unsaved') === '1';
  for (const [key, value] of Object.entries(saved)) {
    if (isSetting(key) && !(keepLocal && localStorage.getItem(key) !== null)) localStorage.setItem(key, value);
  }
  await push(); // first login: uploads what this device already has
  setInterval(() => void push(), 1000);
  window.addEventListener('pagehide', () => void push(true));
  document.addEventListener('visibilitychange', () => void (document.hidden ? push(true) : refresh()));
}

function clearSettings() {
  for (const key of [...settingKeys(), 'unsaved', 'lines']) localStorage.removeItem(key);
}

export async function logout() {
  await push();
  if (Object.keys(changes()).length && !confirm('Some changes are not saved yet. Log out and lose them?')) return;
  await fetch('/api/logout', { method: 'POST' });
  saved = {};
  clearSettings();
  localStorage.removeItem('owner');
  location.reload();
}
