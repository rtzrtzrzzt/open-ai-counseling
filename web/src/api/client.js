/**
 * API 封装：JWT、JSON、心理咨询流式 SSE
 * 开发环境 VITE_API_BASE 为空时使用相对路径 /api，由 Vite 代理到后端
 */
const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

const TOKEN_KEY = 'open_ai_counseling_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(t) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

function url(path) {
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${p}`;
}

async function parseJson(res) {
  const text = await res.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = {};
  }
  return body;
}

export async function apiPost(path, data = {}) {
  const res = await fetch(url(path), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: getToken() ? `Bearer ${getToken()}` : ''
    },
    body: JSON.stringify(data)
  });
  const result = await parseJson(res);
  if (res.status === 401) {
    clearToken();
    throw new Error(result.message || '请先登录');
  }
  if (!res.ok || !result.success) {
    throw new Error(result.message || '请求失败');
  }
  return result.data;
}

export async function apiGet(path, query = {}) {
  const qs = new URLSearchParams(query).toString();
  const full = qs ? `${path}?${qs}` : path;
  const res = await fetch(url(full), {
    headers: {
      Authorization: getToken() ? `Bearer ${getToken()}` : ''
    }
  });
  const result = await parseJson(res);
  if (res.status === 401) {
    clearToken();
    throw new Error(result.message || '请先登录');
  }
  if (!res.ok || !result.success) {
    throw new Error(result.message || '请求失败');
  }
  return result.data;
}

export async function apiDelete(path) {
  const res = await fetch(url(path), {
    method: 'DELETE',
    headers: {
      Authorization: getToken() ? `Bearer ${getToken()}` : ''
    }
  });
  const result = await parseJson(res);
  if (res.status === 401) {
    clearToken();
    throw new Error(result.message || '请先登录');
  }
  if (!res.ok || !result.success) {
    throw new Error(result.message || '请求失败');
  }
  return result.data;
}

export async function apiPut(path, data = {}) {
  const res = await fetch(url(path), {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: getToken() ? `Bearer ${getToken()}` : ''
    },
    body: JSON.stringify(data)
  });
  const result = await parseJson(res);
  if (res.status === 401) {
    clearToken();
    throw new Error(result.message || '请先登录');
  }
  if (!res.ok || !result.success) {
    throw new Error(result.message || '请求失败');
  }
  return result.data;
}

/**
 * 心理咨询流式对话（SSE over fetch body stream）
 * @returns {Promise<Object>} done 事件的 data（含 userMessage, assistantMessage）
 */
export function postPsychMessageStream(body, handlers = {}) {
  const {
    onChunk = () => {},
    onStatus = () => {},
    onDone = () => {},
    onError = () => {},
    signal
  } = handlers;

  return new Promise((resolve, reject) => {
    let settled = false;
    const settleOk = (data) => {
      if (settled) return;
      settled = true;
      resolve(data);
    };
    const settleErr = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    fetch(url('/api/ai-psych/message-stream'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getToken()}`
      },
      body: JSON.stringify(body),
      signal
    })
      .then(async (res) => {
        if (res.status === 401) {
          clearToken();
          const err = new Error('登录已过期，请重新登录');
          onError(err);
          return settleErr(err);
        }
        if (!res.ok) {
          const j = await parseJson(res);
          const err = new Error(j.message || '请求失败');
          onError(err);
          return settleErr(err);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let currentEvent = '';

        const pump = () =>
          reader.read().then(({ done, value }) => {
            if (done) {
              if (!settled) {
                const err = new Error('流已结束但未收到完成事件');
                onError(err);
                settleErr(err);
              }
              return;
            }
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';
            for (const line of lines) {
              if (line.startsWith('event: ')) {
                currentEvent = line.slice(7).trim();
              } else if (line.startsWith('data: ') && currentEvent) {
                try {
                  const data = JSON.parse(line.slice(6));
                  if (currentEvent === 'chunk' && data.content) {
                    onChunk(data.content);
                  } else if (currentEvent === 'status' && data.message) {
                    onStatus(data);
                  } else if (currentEvent === 'done') {
                    onDone(data);
                    settleOk(data);
                  } else if (currentEvent === 'error') {
                    const err = new Error(data.message || '未知错误');
                    onError(err);
                    settleErr(err);
                  }
                } catch (_) {
                  /* 忽略单行解析错误 */
                }
                currentEvent = '';
              }
            }
            return pump();
          });

        return pump();
      })
      .catch((err) => {
        if (err.name === 'AbortError') {
          const e = new Error('已中断');
          e.name = 'AbortError';
          settleErr(e);
          return;
        }
        onError(err);
        settleErr(err);
      });
  });
}

/** 登录并保存 token */
export async function login(email, password) {
  const data = await apiPost('/api/auth/login', { email, password });
  if (data.token) setToken(data.token);
  return data;
}

export async function register(email, password, name) {
  const data = await apiPost('/api/auth/register', { email, password, name });
  if (data.token) setToken(data.token);
  return data;
}
