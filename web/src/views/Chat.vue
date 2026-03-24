<template>
  <div class="chat">
    <header class="bar">
      <button type="button" class="back" @click="goBack">←</button>
      <div class="titles">
        <div class="main-title">{{ sessionTitle || '心理咨询' }}</div>
        <div v-if="isEnded" class="tag">已结束 · 只读</div>
      </div>
    </header>

    <div class="scroll">
      <p v-if="loading" class="muted">加载中…</p>
      <template v-else>
        <p v-if="!messages.length" class="greeting">{{ emptyGreeting }}</p>
        <div
          v-for="(m, i) in messages"
          :key="m._id || i"
          class="bubble-row"
          :class="m.role === 'user' ? 'me' : 'ai'"
        >
          <div class="bubble">{{ m.content }}</div>
        </div>
      </template>
    </div>

    <footer v-if="!isEnded" class="footer">
      <textarea
        v-model="input"
        rows="2"
        placeholder="输入消息…"
        :disabled="sending"
        @keydown.enter.exact.prevent="onSend"
      />
      <div class="btns">
        <button type="button" class="ghost" :disabled="!sending" @click="stopStream">停止</button>
        <button type="button" class="primary" :disabled="sending || !input.trim()" @click="onSend">
          发送
        </button>
        <button type="button" class="warn" :disabled="sending || !messages.length" @click="endRound">
          结束本次对话
        </button>
      </div>
    </footer>
    <p v-if="err" class="err">{{ err }}</p>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { apiGet, apiPost, postPsychMessageStream } from '../api/client';

const route = useRoute();
const router = useRouter();

const consultationId = computed(() => route.params.consultationId);
const sessionId = computed(() => route.params.sessionId);
const isEnded = computed(() => route.query.ended === '1' || route.query.ended === 'true');

const loading = ref(true);
const sessionTitle = ref('');
const consultationContext = ref('');
const messages = ref([]);
const input = ref('');
const sending = ref(false);
const err = ref('');

const emptyGreeting =
  '你好，我是你的心理咨询师。接下来我们会进行几次对话，我会先了解你的情况，再一起设定目标。请放心，这里的内容会保密。我们可以开始了。';

let abortCtrl = null;
let sendGen = 0;

async function loadSession() {
  loading.value = true;
  err.value = '';
  try {
    const res = await apiGet(
      `/api/psych-consultation/${consultationId.value}/session/${sessionId.value}`
    );
    sessionTitle.value = res.sessionTitle || '';
    consultationContext.value = res.consultationContext || '';
    messages.value = (res.messages || []).map((m) => ({
      _id: m._id,
      role: m.role,
      content: m.content || ''
    }));
  } catch (e) {
    err.value = e.message || '加载失败';
    messages.value = [];
  } finally {
    loading.value = false;
  }
}

function goBack() {
  router.push(`/project/${consultationId.value}`);
}

async function onSend() {
  const text = input.value.trim();
  if (!text || sending.value || isEnded.value) return;

  const myGen = ++sendGen;
  if (abortCtrl) {
    try {
      abortCtrl.abort();
    } catch (_) {}
  }
  abortCtrl = new AbortController();

  sending.value = true;
  input.value = '';

  const userMsg = {
    _id: `local-u-${Date.now()}`,
    role: 'user',
    content: text
  };
  const asstMsg = {
    _id: `local-a-${Date.now()}`,
    role: 'assistant',
    content: ''
  };
  messages.value = [...messages.value, userMsg, asstMsg];

  const historyForApi = messages.value.slice(0, -2).map((m) => ({
    role: m.role,
    content: m.content || ''
  }));

  try {
    await postPsychMessageStream(
      {
        sessionId: sessionId.value,
        content: text,
        consultationContext: consultationContext.value,
        history: historyForApi
      },
      {
        signal: abortCtrl.signal,
        onChunk: (delta) => {
          if (myGen !== sendGen) return;
          const list = messages.value.slice();
          const last = list[list.length - 1];
          if (last && last.role === 'assistant') {
            last.content = (last.content || '') + delta;
            messages.value = list;
          }
        },
        onStatus: () => {},
        onDone: (data) => {
          if (myGen !== sendGen) return;
          const um = data.userMessage;
          const am = data.assistantMessage;
          if (um && am) {
            messages.value = [
              ...messages.value.slice(0, -2),
              { _id: um._id, role: 'user', content: um.content },
              { _id: am._id, role: 'assistant', content: am.content }
            ];
          }
        },
        onError: (e) => {
          err.value = e.message || '发送失败';
        }
      }
    );
  } catch (e) {
    if (e.name === 'AbortError') {
      messages.value = messages.value.slice(0, -2);
      input.value = text;
    } else {
      messages.value = messages.value.slice(0, -2);
      input.value = text;
      err.value = e.message || '发送失败';
    }
  } finally {
    if (myGen === sendGen) {
      sending.value = false;
      abortCtrl = null;
    }
  }
}

function stopStream() {
  sendGen += 1;
  if (abortCtrl) {
    try {
      abortCtrl.abort();
    } catch (_) {}
    abortCtrl = null;
  }
  sending.value = false;
}

async function endRound() {
  if (!confirm('结束本次对话？系统将生成摘要，之后可在项目中新建对话继续。')) return;
  try {
    await apiPost(
      `/api/psych-consultation/${consultationId.value}/session/${sessionId.value}/end`,
      {
        messages: messages.value.map((m) => ({
          role: m.role,
          content: m.content || ''
        }))
      }
    );
    router.push(`/project/${consultationId.value}`);
  } catch (e) {
    err.value = e.message || '结束失败';
  }
}

onMounted(loadSession);
watch(
  () => [route.params.consultationId, route.params.sessionId],
  () => loadSession()
);
</script>

<style scoped>
.chat {
  display: flex;
  flex-direction: column;
  min-height: calc(100vh - 100px);
  max-width: 640px;
  margin: 0 auto;
}
.bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}
.back {
  border: 1px solid #e5e7eb;
  background: #fff;
  border-radius: 8px;
  padding: 8px 12px;
}
.titles {
  flex: 1;
}
.main-title {
  font-weight: 600;
}
.tag {
  font-size: 12px;
  color: #6b7280;
  margin-top: 2px;
}
.scroll {
  flex: 1;
  overflow-y: auto;
  padding-bottom: 16px;
}
.greeting {
  font-size: 15px;
  line-height: 1.65;
  color: #374151;
  padding: 12px;
  background: #fff;
  border-radius: 10px;
  border: 1px solid #e5e7eb;
}
.bubble-row {
  display: flex;
  margin-bottom: 10px;
}
.bubble-row.me {
  justify-content: flex-end;
}
.bubble-row.ai {
  justify-content: flex-start;
}
.bubble {
  max-width: 85%;
  padding: 10px 14px;
  border-radius: 14px;
  font-size: 15px;
  line-height: 1.5;
  white-space: pre-wrap;
}
.me .bubble {
  background: #111;
  color: #fff;
}
.ai .bubble {
  background: #fff;
  border: 1px solid #e5e7eb;
}
.footer {
  position: sticky;
  bottom: 0;
  background: #f4f6f5;
  padding-top: 10px;
}
textarea {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid #d1d5db;
  border-radius: 10px;
  resize: vertical;
  min-height: 52px;
}
.btns {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.primary {
  padding: 10px 18px;
  background: #111;
  color: #fff;
  border: none;
  border-radius: 8px;
}
.ghost {
  padding: 10px 14px;
  border: 1px solid #d1d5db;
  background: #fff;
  border-radius: 8px;
}
.warn {
  padding: 10px 14px;
  border: 1px solid #fcd34d;
  background: #fffbeb;
  border-radius: 8px;
  margin-left: auto;
}
.err {
  color: #b91c1c;
  font-size: 14px;
  margin-top: 8px;
}
.muted {
  color: #9ca3af;
}
</style>
