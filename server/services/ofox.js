/**
 * Ofox AI API（OpenAI Chat Completions 兼容）
 * 从原健康平台抽取，供本开源项目独立使用
 */

const https = require('https');

const OFOX_CONFIG = {
  host: 'api.ofox.ai',
  path: '/v1/chat/completions',
  model: (process.env.OFOX_MODEL && String(process.env.OFOX_MODEL).trim()) || 'moonshotai/kimi-k2.5'
};

function resolveTemperatureForOfoxModel(modelId, requested) {
  const mid = String(modelId || '').trim();
  const requiresFixedOne =
    mid === 'moonshotai/kimi-k2.5' ||
    mid.endsWith('/kimi-k2.5') ||
    mid.includes('kimi-k2.5');
  if (requiresFixedOne) return 1;
  const n = Number(requested);
  return Number.isFinite(n) ? n : 0.7;
}

function normalizeMessageContent(raw) {
  if (raw == null) return '';
  if (typeof raw === 'string') return raw.trim();
  if (!Array.isArray(raw)) return '';
  const parts = [];
  for (const p of raw) {
    if (p == null) continue;
    if (typeof p === 'string') parts.push(p);
    else if (typeof p === 'object' && typeof p.text === 'string') parts.push(p.text);
  }
  return parts.join('').trim();
}

function extractStreamDeltaText(delta) {
  if (!delta || typeof delta !== 'object') return '';
  if (typeof delta.content === 'string' && delta.content) return delta.content;
  if (Array.isArray(delta.content) && delta.content.length > 0) {
    const parts = [];
    for (const p of delta.content) {
      if (typeof p === 'string') parts.push(p);
      else if (p && typeof p.text === 'string') parts.push(p.text);
    }
    const s = parts.join('');
    if (s) return s;
  }
  if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
    return delta.reasoning_content;
  }
  return '';
}

function callOfox(messages, options = {}) {
  const { temperature = 0.7, maxTokens = 65536, timeout = 120000 } = options;
  const effectiveTemperature = resolveTemperatureForOfoxModel(OFOX_CONFIG.model, temperature);

  return new Promise((resolve, reject) => {
    const apiKey = process.env.OFOX_API_KEY;
    if (!apiKey) {
      return reject(new Error('环境变量 OFOX_API_KEY 未配置'));
    }

    const payload = JSON.stringify({
      model: OFOX_CONFIG.model,
      messages,
      temperature: effectiveTemperature,
      max_tokens: maxTokens
    });

    const req = https.request(
      {
        host: OFOX_CONFIG.host,
        path: OFOX_CONFIG.path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'Content-Length': Buffer.byteLength(payload)
        },
        timeout
      },
      (res) => {
        const status = res.statusCode || 0;
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            if (status >= 400) {
              try {
                const pe = JSON.parse(raw || '{}');
                const em = pe.error && pe.error.message ? pe.error.message : `Ofox HTTP ${status}`;
                return reject(new Error(em));
              } catch (_) {
                return reject(new Error(`Ofox HTTP ${status}`));
              }
            }
            const parsed = JSON.parse(raw || '{}');
            if (parsed.error) {
              return reject(new Error(`Ofox API: ${parsed.error.message || '未知错误'}`));
            }
            const rawC = parsed?.choices?.[0]?.message?.content;
            const text = normalizeMessageContent(rawC);
            if (!text) {
              return reject(new Error('AI 回复为空，请稍后重试'));
            }
            resolve(text);
          } catch (err) {
            reject(new Error('解析 AI 响应失败'));
          }
        });
      }
    );

    req.on('error', (err) => reject(err));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('AI 请求超时，请稍后重试'));
    });
    req.write(payload);
    req.end();
  });
}

function callOfoxWithTools(messages, tools, options = {}) {
  const { temperature = 0.7, maxTokens = 65536, timeout = 120000 } = options;
  const effectiveTemperature = resolveTemperatureForOfoxModel(OFOX_CONFIG.model, temperature);

  return new Promise((resolve, reject) => {
    const apiKey = process.env.OFOX_API_KEY;
    if (!apiKey) {
      return reject(new Error('环境变量 OFOX_API_KEY 未配置'));
    }

    const payload = JSON.stringify({
      model: OFOX_CONFIG.model,
      messages,
      tools: Array.isArray(tools) ? tools : [],
      tool_choice: 'auto',
      temperature: effectiveTemperature,
      max_tokens: maxTokens
    });

    const req = https.request(
      {
        host: OFOX_CONFIG.host,
        path: OFOX_CONFIG.path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'Content-Length': Buffer.byteLength(payload)
        },
        timeout
      },
      (res) => {
        const status = res.statusCode || 0;
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            if (status >= 400) {
              try {
                const pe = JSON.parse(raw || '{}');
                const em = pe.error && pe.error.message ? pe.error.message : `Ofox HTTP ${status}`;
                return reject(new Error(em));
              } catch (_) {
                return reject(new Error(`Ofox HTTP ${status}`));
              }
            }
            const parsed = JSON.parse(raw || '{}');
            if (parsed.error) {
              return reject(new Error(`Ofox API: ${parsed.error.message || '未知错误'}`));
            }
            const choice = parsed?.choices?.[0];
            const msg = choice?.message;
            const finishReason = choice?.finish_reason || 'stop';
            if (!msg) {
              return reject(new Error('AI 回复为空，请稍后重试'));
            }
            const outContent = normalizeMessageContent(msg.content);
            resolve({
              content: outContent,
              tool_calls: msg.tool_calls || [],
              finish_reason: finishReason
            });
          } catch (err) {
            reject(new Error('解析 AI 响应失败'));
          }
        });
      }
    );

    req.on('error', (err) => reject(err));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('AI 请求超时，请稍后重试'));
    });
    req.write(payload);
    req.end();
  });
}

function callOfoxWithToolsStream(messages, tools, options = {}) {
  const {
    temperature = 0.7,
    maxTokens = 65536,
    timeout = 120000,
    onChunk = () => {}
  } = options;

  const effectiveTemperature = resolveTemperatureForOfoxModel(OFOX_CONFIG.model, temperature);

  return new Promise((resolve, reject) => {
    const apiKey = process.env.OFOX_API_KEY;
    if (!apiKey) {
      return reject(new Error('环境变量 OFOX_API_KEY 未配置'));
    }

    const payload = JSON.stringify({
      model: OFOX_CONFIG.model,
      messages,
      tools: Array.isArray(tools) ? tools : [],
      tool_choice: 'auto',
      stream: true,
      temperature: effectiveTemperature,
      max_tokens: maxTokens
    });

    const req = https.request(
      {
        host: OFOX_CONFIG.host,
        path: OFOX_CONFIG.path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'Content-Length': Buffer.byteLength(payload)
        },
        timeout
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 400) {
          let errBody = '';
          res.on('data', (c) => {
            errBody += c;
          });
          res.on('end', () => {
            try {
              const pe = JSON.parse(errBody || '{}');
              reject(new Error(pe.error?.message || `Ofox HTTP ${status}`));
            } catch (_) {
              reject(new Error(`Ofox HTTP ${status}`));
            }
          });
          return;
        }

        let buffer = '';
        let fullContent = '';
        let finishReason = null;
        const toolCallsAccum = {};
        let resolved = false;

        const doResolve = () => {
          if (resolved) return;
          resolved = true;
          const toolCallsList = Object.keys(toolCallsAccum)
            .sort((a, b) => Number(a) - Number(b))
            .map((k) => toolCallsAccum[k])
            .filter((tc) => tc.function.name);
          resolve({
            content: fullContent.trim(),
            tool_calls: toolCallsList,
            finish_reason: finishReason || (toolCallsList.length > 0 ? 'tool_calls' : 'stop')
          });
        };

        const processLine = (line) => {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) return;
          const data = trimmed.startsWith('data: ') ? trimmed.slice(6).trim() : trimmed.slice(5).trim();
          if (data === '[DONE]') {
            doResolve();
            return;
          }
          try {
            const parsed = JSON.parse(data);
            const choice = parsed?.choices?.[0];
            if (!choice) return;
            const delta = choice.delta || {};
            if (choice.finish_reason) finishReason = choice.finish_reason;

            let textFrag = extractStreamDeltaText(delta);
            const msgPart = choice.message;
            if (!textFrag && msgPart && typeof msgPart.content === 'string' && msgPart.content) {
              textFrag = msgPart.content;
            }
            if (textFrag) {
              fullContent += textFrag;
              onChunk(textFrag);
            }
            if (delta.tool_calls && Array.isArray(delta.tool_calls)) {
              for (const tc of delta.tool_calls) {
                const idx = tc.index ?? 0;
                if (!toolCallsAccum[idx]) {
                  toolCallsAccum[idx] = { id: '', function: { name: '', arguments: '' } };
                }
                if (tc.id) toolCallsAccum[idx].id = tc.id;
                if (tc.function) {
                  if (tc.function.name) toolCallsAccum[idx].function.name = tc.function.name;
                  if (tc.function.arguments) {
                    toolCallsAccum[idx].function.arguments += tc.function.arguments || '';
                  }
                }
              }
            }
            if (finishReason) doResolve();
          } catch (_) {}
        };

        res.on('data', (chunk) => {
          buffer += chunk.toString();
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (line.trim()) processLine(line);
          }
        });

        res.on('end', () => {
          if (buffer.trim()) {
            buffer.split('\n').forEach((line) => {
              if (line.trim()) processLine(line);
            });
          }
          if (!resolved) {
            if (fullContent || Object.keys(toolCallsAccum).length > 0) {
              doResolve();
            } else {
              resolved = true;
              reject(new Error('AI 回复为空，请稍后重试'));
            }
          }
        });
      }
    );

    req.on('error', (err) => reject(err));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('AI 请求超时，请稍后重试'));
    });
    req.write(payload);
    req.end();
  });
}

module.exports = { callOfox, callOfoxWithTools, callOfoxWithToolsStream };
