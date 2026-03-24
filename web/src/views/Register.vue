<template>
  <div class="card">
    <h1>注册</h1>
    <form @submit.prevent="submit">
      <label>昵称</label>
      <input v-model="name" type="text" maxlength="40" placeholder="可选，默认「用户」" />
      <label>邮箱</label>
      <input v-model="email" type="email" autocomplete="email" required />
      <label>密码（至少 8 位）</label>
      <input v-model="password" type="password" autocomplete="new-password" required minlength="8" />
      <p v-if="err" class="err">{{ err }}</p>
      <button type="submit" :disabled="loading">注册并登录</button>
    </form>
    <p class="muted">
      已有账号？
      <router-link to="/login">登录</router-link>
    </p>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { register } from '../api/client';

const router = useRouter();
const name = ref('');
const email = ref('');
const password = ref('');
const err = ref('');
const loading = ref(false);

async function submit() {
  err.value = '';
  loading.value = true;
  try {
    await register(email.value.trim(), password.value, name.value.trim() || '用户');
    router.replace('/');
  } catch (e) {
    err.value = e.message || '注册失败';
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.card {
  max-width: 360px;
  margin: 40px auto;
  background: #fff;
  padding: 24px;
  border-radius: 12px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.06);
}
h1 {
  margin: 0 0 20px;
  font-size: 1.25rem;
}
label {
  display: block;
  font-size: 14px;
  margin-bottom: 4px;
  color: #374151;
}
input {
  width: 100%;
  padding: 10px 12px;
  margin-bottom: 14px;
  border: 1px solid #d1d5db;
  border-radius: 8px;
}
button[type='submit'] {
  width: 100%;
  padding: 12px;
  background: #111;
  color: #fff;
  border: none;
  border-radius: 8px;
  margin-top: 8px;
}
button:disabled {
  opacity: 0.6;
}
.err {
  color: #b91c1c;
  font-size: 14px;
}
.muted {
  margin-top: 16px;
  font-size: 14px;
  color: #6b7280;
}
</style>
