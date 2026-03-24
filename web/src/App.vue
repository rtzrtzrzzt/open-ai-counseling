<template>
  <div class="app-shell">
    <header class="top-bar">
      <router-link to="/" class="brand">AI 心理咨询</router-link>
      <nav v-if="user">
        <span class="who">{{ user.email }}</span>
        <button type="button" class="linkish" @click="logout">退出</button>
      </nav>
    </header>
    <main class="main">
      <router-view />
    </main>
  </div>
</template>

<script setup>
import { ref, onMounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import { getToken, clearToken, apiGet } from './api/client';

const router = useRouter();
const user = ref(null);

async function loadMe() {
  if (!getToken()) {
    user.value = null;
    return;
  }
  try {
    const data = await apiGet('/auth/me');
    user.value = data;
  } catch {
    user.value = null;
    clearToken();
  }
}

function logout() {
  clearToken();
  user.value = null;
  router.push('/login');
}

onMounted(loadMe);
watch(
  () => router.currentRoute.value.fullPath,
  () => loadMe()
);
</script>

<style scoped>
.app-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
.top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 20px;
  background: #fff;
  border-bottom: 1px solid #e5e7eb;
}
.brand {
  font-weight: 700;
  text-decoration: none;
  color: #111;
}
.who {
  font-size: 14px;
  color: #6b7280;
  margin-right: 12px;
}
.linkish {
  border: none;
  background: none;
  color: #0d6efd;
  padding: 0;
}
.main {
  flex: 1;
  padding: 16px;
  max-width: 720px;
  margin: 0 auto;
  width: 100%;
}
</style>
