<script setup lang="ts">
import { ref } from 'vue';

const username = ref('');
const password = ref('');
const error = ref('');
const waiting = ref(false);

async function submit() {
  waiting.value = true;
  error.value = '';
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username.value, password: password.value }),
    });
    if (res.ok) return location.reload();
    error.value = (await res.json()).message ?? 'Cannot log in';
  } catch {
    error.value = 'Cannot reach the server';
  }
  waiting.value = false;
}
</script>

<template>
  <form class="login" @submit.prevent="submit">
    <img src="/logo.png" alt="TR XAUUSD" />
    <input v-model="username" placeholder="Username" autocomplete="username" autocapitalize="none" required />
    <input v-model="password" type="password" placeholder="Password" autocomplete="current-password" required />
    <p v-if="error" role="alert">{{ error }}</p>
    <button :disabled="waiting">{{ waiting ? 'Please wait…' : 'Log in' }}</button>
  </form>
</template>
