<template>
  <div>
    <div class="head">
      <h1>咨询项目</h1>
      <button type="button" class="primary" :disabled="busy" @click="onNew">+ 新建咨询</button>
    </div>
    <p class="hint">每个项目可有多次独立对话，系统会保留跨对话的档案与摘要记忆。</p>
    <p v-if="error" class="err">{{ error }}</p>
    <ul v-if="!loading && list.length" class="list">
      <li v-for="c in list" :key="c.consultationId" class="item">
        <router-link :to="`/project/${c.consultationId}`" class="tap">
          <div class="title">{{ c.title || '未命名项目' }}</div>
          <div class="meta">
            {{ c.status === 'done' ? '已结束' : '进行中' }} · {{ (c.sessions || []).length }} 次对话
          </div>
        </router-link>
        <button type="button" class="danger" @click.prevent="remove(c.consultationId)">删除</button>
      </li>
    </ul>
    <p v-else-if="!loading" class="muted">暂无项目，点击「新建咨询」开始。</p>
    <p v-if="loading">加载中…</p>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { apiGet, apiPost, apiDelete } from '../api/client';

const router = useRouter();
const list = ref([]);
const loading = ref(true);
const error = ref('');
const busy = ref(false);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const data = await apiGet('/api/psych-consultation/list', { limit: 50 });
    list.value = Array.isArray(data) ? data : [];
  } catch (e) {
    error.value = e.message || '加载失败';
    list.value = [];
  } finally {
    loading.value = false;
  }
}

async function onNew() {
  busy.value = true;
  error.value = '';
  try {
    const created = await apiPost('/api/psych-consultation', {});
    const consultationId = created.consultationId || created._id;
    const started = await apiPost(`/api/psych-consultation/${consultationId}/session/start`, {});
    const sessionId = started.sessionId;
    if (!consultationId || !sessionId) {
      throw new Error('创建会话失败');
    }
    router.push(`/chat/${consultationId}/${sessionId}`);
  } catch (e) {
    error.value = e.message || '操作失败';
  } finally {
    busy.value = false;
  }
}

async function remove(id) {
  if (!confirm('确定删除该项目？所有对话记录将不可恢复。')) return;
  try {
    await apiDelete(`/api/psych-consultation/${id}`);
    await load();
  } catch (e) {
    error.value = e.message || '删除失败';
  }
}

onMounted(load);
</script>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}
h1 {
  margin: 0;
  font-size: 1.35rem;
}
.primary {
  padding: 10px 16px;
  background: #111;
  color: #fff;
  border: none;
  border-radius: 8px;
  white-space: nowrap;
}
.hint {
  font-size: 14px;
  color: #6b7280;
  margin: 0 0 16px;
}
.list {
  list-style: none;
  padding: 0;
  margin: 0;
}
.item {
  display: flex;
  align-items: center;
  gap: 8px;
  background: #fff;
  border-radius: 10px;
  margin-bottom: 10px;
  border: 1px solid #e5e7eb;
  overflow: hidden;
}
.tap {
  flex: 1;
  padding: 14px 16px;
  text-decoration: none;
  color: inherit;
}
.title {
  font-weight: 600;
}
.meta {
  font-size: 13px;
  color: #6b7280;
  margin-top: 4px;
}
.danger {
  margin-right: 12px;
  padding: 8px 12px;
  border: 1px solid #fecaca;
  background: #fef2f2;
  color: #b91c1c;
  border-radius: 8px;
  font-size: 13px;
}
.err {
  color: #b91c1c;
  font-size: 14px;
}
.muted {
  color: #9ca3af;
  font-size: 14px;
}
</style>
