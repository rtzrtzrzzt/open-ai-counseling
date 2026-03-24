<template>
  <div>
    <button type="button" class="back" @click="$router.push('/')">← 返回列表</button>
    <h1>{{ detail.title || '咨询项目' }}</h1>
    <p class="status">{{ projectEnded ? '已结束' : '进行中' }}</p>

    <section v-if="detail.projectEvaluation" class="eval">
      <h2>项目评价</h2>
      <div class="eval-body">{{ detail.projectEvaluation }}</div>
    </section>

    <div v-if="!projectEnded" class="actions">
      <button type="button" class="primary" :disabled="busy" @click="newSession">新建对话</button>
      <button type="button" class="secondary" :disabled="busy || !sessions.length" @click="endProject">
        结束整个项目
      </button>
    </div>

    <h2>对话记录</h2>
    <ul class="sessions">
      <li v-for="(s, idx) in sessions" :key="s.sessionKey" class="row">
        <router-link
          :to="`/chat/${consultationId}/${s.sessionKey}?ended=${s.ended ? 1 : 0}`"
          class="link"
        >
          <span class="t">{{ s.displayTitle }}</span>
          <span class="sub">{{ s.summaryPreview }}</span>
        </router-link>
        <button
          v-if="!projectEnded"
          type="button"
          class="del"
          @click.prevent="delSession(s.sessionKey)"
        >
          删
        </button>
      </li>
    </ul>
    <p v-if="!loading && !sessions.length" class="muted">暂无对话，点击「新建对话」。</p>
    <p v-if="error" class="err">{{ error }}</p>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { apiGet, apiPost, apiPut, apiDelete } from '../api/client';

const route = useRoute();
const router = useRouter();
const consultationId = computed(() => route.params.consultationId);

const detail = ref({
  title: '',
  status: '',
  projectEvaluation: '',
  sessions: []
});
const loading = ref(true);
const error = ref('');
const busy = ref(false);

const projectEnded = computed(
  () => detail.value.status === 'done' || detail.value.status === 'completed'
);

const sessions = computed(() => {
  const raw = detail.value.sessions || [];
  return raw.map((s, index) => {
    const sid = s._id || s.id || s.sessionId || '';
    const summary = s.summary || '';
    const summaryPreview = summary
      ? summary.slice(0, 36) + (summary.length > 36 ? '…' : '')
      : '暂无摘要';
    const displayTitle = s.title || `第 ${s.sessionNumber || index + 1} 次对话`;
    return {
      ...s,
      sessionKey: sid,
      ended: !!(s.endedAt || s.ended),
      displayTitle,
      summaryPreview
    };
  });
});

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const d = await apiGet(`/api/psych-consultation/${consultationId.value}`);
    detail.value = d || {};
  } catch (e) {
    error.value = e.message || '加载失败';
  } finally {
    loading.value = false;
  }
}

async function newSession() {
  busy.value = true;
  try {
    const res = await apiPost(`/api/psych-consultation/${consultationId.value}/session/start`, {});
    const sid = res.sessionId;
    if (sid) router.push(`/chat/${consultationId.value}/${sid}`);
  } catch (e) {
    error.value = e.message || '启动失败';
  } finally {
    busy.value = false;
  }
}

function endProject() {
  if (!confirm('确定结束整个项目？结束后不能再新建对话。')) return;
  busy.value = true;
  apiPost(`/api/psych-consultation/${consultationId.value}/end`, {})
    .then(() => load())
    .catch((e) =>
      apiPut(`/api/psych-consultation/${consultationId.value}`, { status: 'done' })
        .then(() => load())
        .catch(() => {
          error.value = e.message || '结束失败';
        })
    )
    .finally(() => {
      busy.value = false;
    });
}

async function delSession(sessionId) {
  if (!confirm('删除该对话？不可恢复。')) return;
  try {
    await apiDelete(`/api/psych-consultation/${consultationId.value}/session/${sessionId}`);
    await load();
  } catch (e) {
    error.value = e.message || '删除失败';
  }
}

onMounted(load);
watch(consultationId, load);
</script>

<style scoped>
.back {
  border: none;
  background: none;
  color: #0d6efd;
  padding: 0 0 12px;
  font-size: 15px;
}
h1 {
  margin: 0 0 4px;
  font-size: 1.35rem;
}
.status {
  margin: 0 0 16px;
  font-size: 14px;
  color: #6b7280;
}
.eval {
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  padding: 16px;
  margin-bottom: 20px;
}
.eval h2 {
  margin: 0 0 8px;
  font-size: 1rem;
}
.eval-body {
  white-space: pre-wrap;
  font-size: 14px;
  line-height: 1.6;
}
.actions {
  display: flex;
  gap: 10px;
  margin-bottom: 20px;
  flex-wrap: wrap;
}
.primary {
  padding: 10px 16px;
  background: #111;
  color: #fff;
  border: none;
  border-radius: 8px;
}
.secondary {
  padding: 10px 16px;
  background: #fff;
  border: 1px solid #d1d5db;
  border-radius: 8px;
}
h2 {
  font-size: 1rem;
  margin: 0 0 10px;
}
.sessions {
  list-style: none;
  padding: 0;
  margin: 0;
}
.row {
  display: flex;
  align-items: center;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  margin-bottom: 8px;
}
.link {
  flex: 1;
  padding: 12px 14px;
  text-decoration: none;
  color: inherit;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.t {
  font-weight: 500;
}
.sub {
  font-size: 13px;
  color: #6b7280;
}
.del {
  margin-right: 10px;
  padding: 6px 10px;
  font-size: 13px;
  border: 1px solid #fecaca;
  background: #fef2f2;
  color: #b91c1c;
  border-radius: 6px;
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
