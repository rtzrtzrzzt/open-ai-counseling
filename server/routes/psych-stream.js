/**
 * 心理咨询专用流式对话（SSE）
 * POST /api/ai-psych/message-stream
 * 仅允许 sessionId 以 psych_ 开头且属于当前用户的咨询项目
 */
const express = require('express');
const { getDB } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { fail, serverError } = require('../utils/response');
const { callOfoxWithToolsStream } = require('../services/ofox');
const { getCounselorSystemPrompt } = require('../data/counselor-prompt');
const { getCurrentTimeString } = require('../utils/current-time');

const router = express.Router();

function writeSSE(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/**
 * 校验 psych 会话是否挂在该用户的某一咨询项目下
 */
async function sessionBelongsToUser(db, ownerId, sessionId) {
  const docs = await db.collection('psych_consultations').find({ accountId: ownerId }).toArray();
  for (const c of docs) {
    for (const s of c.sessions || []) {
      if (s.sessionId === sessionId) return true;
    }
  }
  return false;
}

router.post('/message-stream', requireAuth, async (req, res) => {
  const ownerId = req.userId;
  const db = getDB();

  let {
    sessionId,
    content = '',
    consultationContext = ''
  } = req.body || {};

  content = String(content).trim();
  sessionId = sessionId ? String(sessionId) : '';

  if (!sessionId.startsWith('psych_')) {
    return fail(res, '仅支持心理咨询会话（psych_ 前缀）', 400);
  }
  if (!content) {
    return fail(res, '请输入消息内容', 400);
  }

  const allowed = await sessionBelongsToUser(db, ownerId, sessionId);
  if (!allowed) {
    return fail(res, '会话不存在或无权限', 403);
  }

  const now = Date.now();
  const userMsgDoc = {
    sessionId,
    ownerId,
    role: 'user',
    content,
    createTime: now
  };

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (res.flushHeaders) res.flushHeaders();

  try {
    const userMsgResult = await db.collection('ai_chat_messages').insertOne(userMsgDoc);

    writeSSE(res, 'status', { message: '正在思考…' });

    const historyMsgs = await db
      .collection('ai_chat_messages')
      .find({ sessionId, ownerId })
      .sort({ createTime: 1 })
      .limit(48)
      .toArray();

    const counselorPrompt = getCounselorSystemPrompt();
    const ctxBlock =
      consultationContext && String(consultationContext).trim()
        ? '\n\n' + String(consultationContext).trim()
        : '';

    const systemContent = `【${getCurrentTimeString()}】\n\n${counselorPrompt}${ctxBlock}`;

    const modelMessages = [
      { role: 'system', content: systemContent },
      ...historyMsgs.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content || '').trim() || '（空）'
      }))
    ];

    let streamed = '';
    const result = await callOfoxWithToolsStream(modelMessages, [], {
      temperature: 0.7,
      maxTokens: 65536,
      timeout: 120000,
      onChunk: (delta) => {
        streamed += delta;
        writeSSE(res, 'chunk', { content: delta });
      }
    });

    const displayContent = (result.content || streamed || '').trim();
    const assistantMsgDoc = {
      sessionId,
      ownerId,
      role: 'assistant',
      content: displayContent,
      createTime: now + 1
    };
    const assistantMsgResult = await db.collection('ai_chat_messages').insertOne(assistantMsgDoc);

    writeSSE(res, 'done', {
      sessionId,
      userMessage: { _id: userMsgResult.insertedId.toString(), ...userMsgDoc },
      assistantMessage: {
        _id: assistantMsgResult.insertedId.toString(),
        ...assistantMsgDoc
      },
      actionButtons: []
    });
    res.end();
  } catch (err) {
    console.error('[psych-stream]', err);
    if (!res.headersSent) {
      return serverError(res, err);
    }
    try {
      writeSSE(res, 'error', { message: err.message || 'AI 服务异常' });
      res.end();
    } catch (_) {}
  }
});

module.exports = router;
