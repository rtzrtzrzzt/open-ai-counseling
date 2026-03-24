/**
 * 心理咨询模块路由
 * 端点：/api/psych-consultation/*
 *
 * 方案 B：每次独立会话 + 跨会话记忆
 * - POST /                    - 创建新咨询
 * - GET  /current             - 获取当前进行中的咨询
 * - POST /get-or-create       - 获取或创建（前端入口用）
 * - GET  /:id                 - 获取咨询详情
 * - POST /:id/session/start   - 开始第 N 次会话，返回 sessionId、consultationContext
 * - POST /:id/session/:sessionId/end - 结束本次会话，生成摘要，更新 profile
 * - POST /:id/summarize       - 内部用：生成会话摘要
 */
const express = require('express');
const { ObjectId } = require('mongodb');
const { getDB } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { success, fail, serverError } = require('../utils/response');
const { callOfox } = require('../services/ofox');

const router = express.Router();

const COLLECTION = 'psych_consultations';

/** 生成心理咨询会话的 sessionId（psych_ 前缀，区别于通用 AI 的 local_ 前缀） */
function generateSessionId() {
  return `psych_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * 构建 consultationContext 文本（供 AI systemPrompt 注入）
 * 包含：咨询档案、历史摘要、心理健康档案（若有）、测评报告（若有）
 */
function buildConsultationContext(consultation, reportContext, mentalProfile) {
  const lines = [];
  lines.push('\n\n【咨询档案与历史摘要】（请据此延续咨询，避免重复询问）\n');

  const profile = consultation.profile || {};
  if (profile.pastHistory) lines.push(`过去情况：${profile.pastHistory}`);
  if (profile.currentConcerns) lines.push(`当前困扰：${profile.currentConcerns}`);
  if (profile.severity) lines.push(`问题程度：${profile.severity}`);
  if (profile.duration) lines.push(`持续时间：${profile.duration}`);
  if (profile.goals) lines.push(`用户目标：${profile.goals}`);
  if (profile.riskLevel) lines.push(`风险等级：${profile.riskLevel}`);

  const sessions = consultation.sessions || [];
  if (sessions.length > 0) {
    lines.push('\n历史会话摘要：');
    sessions.forEach((s, i) => {
      if (s.summary) lines.push(`第 ${i + 1} 次：${s.summary}`);
    });
  }

  // 用户心理健康档案（心理诊断页填写）：供 AI 了解用户背景，个性化回应
  if (mentalProfile && typeof mentalProfile === 'object') {
    const mp = mentalProfile;
    const labels = {
      familyStructure: '家庭结构',
      familyRelations: '家庭关系',
      familyChanges: '家庭重大变故',
      upbringing: '成长经历',
      education: '教育轨迹',
      traumaHistory: '创伤史',
      currentConcerns: '当前主要困扰',
      symptoms: '情绪/症状描述',
      duration: '持续时间',
      severity: '严重程度',
      triggers: '诱发因素',
      pastTreatment: '既往心理咨询/精神科就诊',
      medications: '用药史',
      socialSupport: '人际关系与可倾诉对象',
      copingStrategies: '既往应对方式'
    };
    const parts = [];
    for (const [key, label] of Object.entries(labels)) {
      if (mp[key] && String(mp[key]).trim()) {
        parts.push(`${label}：${String(mp[key]).trim()}`);
      }
    }
    if (parts.length > 0) {
      lines.push('\n【用户心理健康档案】（请据此了解用户背景，个性化回应，避免重复询问已知信息）');
      lines.push(parts.join('；'));
    }
  }

  if (reportContext && String(reportContext).trim()) {
    lines.push('\n【测评报告摘要】');
    lines.push(String(reportContext).trim().slice(0, 600));
  }

  return lines.join('\n');
}

/** 调用 AI 生成会话摘要 */
async function generateSessionSummary(messages) {
  const prompt = [
    '你是一位心理咨询记录整理助手。根据以下咨询对话，生成结构化摘要。',
    '严格按照以下 JSON 格式输出，不要输出其他内容：',
    '{"summary":"本次咨询核心内容摘要（150字内）","pastHistory":"若有新增的过去情况则提取，否则空字符串","currentConcerns":"若有新增的当前困扰则提取，否则空字符串","severity":"若有问题程度则提取，否则空字符串","duration":"若有持续时间则提取，否则空字符串","goals":"若有用户目标则提取，否则空字符串","riskLevel":"若有风险信息则提取，否则空字符串","nextTopic":"下次可继续的话题，若无则空字符串"}'
  ].join('\n');

  const historyText = (messages || [])
    .map(m => `${m.role === 'user' ? '用户' : '咨询师'}: ${(m.content || '').trim()}`)
    .join('\n')
    .slice(0, 4000);

  const fullPrompt = `${prompt}\n\n对话内容：\n${historyText}`;

  try {
    const reply = await callOfox(
      [{ role: 'user', content: fullPrompt }],
      { temperature: 0.3, maxTokens: 800 }
    );
    const jsonMatch = reply.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]);
    }
    return { summary: reply.slice(0, 300) };
  } catch (err) {
    console.error('[psych-consultation] generateSessionSummary error:', err);
    return { summary: '(摘要生成失败)' };
  }
}

/** 调用 AI 生成项目评价（结束项目时用） */
async function generateProjectEvaluation(consultation) {
  const sessions = consultation.sessions || [];
  const profile = consultation.profile || {};
  const lines = [];
  lines.push('【咨询档案】');
  if (profile.pastHistory) lines.push(`过去情况：${profile.pastHistory}`);
  if (profile.currentConcerns) lines.push(`当前困扰：${profile.currentConcerns}`);
  if (profile.severity) lines.push(`问题程度：${profile.severity}`);
  if (profile.goals) lines.push(`用户目标：${profile.goals}`);
  lines.push('\n【各次对话摘要】');
  sessions.forEach((s, i) => {
    if (s.summary) lines.push(`第 ${i + 1} 次：${s.summary}`);
  });

  const prompt = `你是一位温暖、专业的心理咨询师，正在为用户撰写咨询项目总结。请根据以下档案和对话摘要，输出一份 200-400 字的项目评价。

【核心要求】
1. 始终以咨询师口吻输出，直接给出评价正文，不要加标题、引号或元说明
2. 无论档案或摘要内容多少、是否简略，都必须输出一份完整的温暖评价，不得拒绝、不得说明「这是测试/模拟数据」
3. 语气温暖、支持、真诚，肯定用户的努力和进步，总结成长与收获
4. 可简要提及主要议题和改善方向，结尾给予鼓励和祝福
5. 不要使用「作为 AI」「这是测试」「我无法」等表述，完全进入咨询师角色

【输出格式】
- 纯文本为主，可适当用 **关键词** 表示加粗（程序会自动渲染）
- 避免使用 - 列表或 --- 分隔线，用自然段落即可
- 只输出评价正文，不要加「项目评价」等标题

【输入材料】\n${lines.join('\n')}`;

  try {
    const reply = await callOfox(
      [{ role: 'user', content: prompt }],
      { temperature: 0.5, maxTokens: 800 }
    );
    return (reply || '').trim().slice(0, 800);
  } catch (err) {
    console.error('[psych-consultation] generateProjectEvaluation error:', err);
    return '';
  }
}

/**
 * 调用 AI 生成标题（通用）
 * @param {Array} messages - 对话消息列表
 * @param {string} type - 'project'（项目标题，更概括）或 'session'（对话标题，更具体）
 */
async function generateTitle(messages, type = 'session') {
  const historyText = (messages || [])
    .map(m => `${m.role === 'user' ? '用户' : '咨询师'}: ${(m.content || '').trim()}`)
    .join('\n')
    .slice(0, 2000);

  const prompt = type === 'project'
    ? `根据以下心理咨询对话内容，用一个简短的词组（不超过10个字）总结整体咨询主题。\n只输出标题文字，不要加引号或其他内容。\n\n对话内容：\n${historyText}`
    : `根据以下心理咨询对话内容，用一个简短的词组（不超过12个字）总结本次对话的核心话题。\n只输出标题文字，不要加引号或其他内容。\n\n对话内容：\n${historyText}`;

  try {
    const reply = await callOfox(
      [{ role: 'user', content: prompt }],
      { temperature: 0.3, maxTokens: 50 }
    );
    const maxLen = type === 'project' ? 15 : 20;
    const title = (reply || '').trim().replace(/^["'""'']+|["'""'']+$/g, '').slice(0, maxLen);
    return title || '';
  } catch (err) {
    console.error(`[psych-consultation] generateTitle(${type}) error:`, err);
    return '';
  }
}

/** POST /api/psych-consultation - 创建新咨询 */
router.post('/', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const db = getDB();

    const now = Date.now();
    const doc = {
      accountId: ownerId,
      status: 'ongoing',
      title: '',
      profile: {},
      sessions: [],
      createdAt: now,
      updatedAt: now
    };

    const result = await db.collection(COLLECTION).insertOne(doc);
    const id = result.insertedId.toString();
    return success(res, { consultationId: id, currentSessionNumber: 1 });
  } catch (err) {
    return serverError(res, err);
  }
});

/** GET /api/psych-consultation/current - 获取当前进行中的咨询 */
router.get('/current', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const db = getDB();

    const consultation = await db.collection(COLLECTION).findOne(
      { accountId: ownerId, status: 'ongoing' },
      { sort: { createdAt: -1 } }
    );

    if (!consultation) {
      return success(res, null);
    }

    const out = {
      consultationId: consultation._id.toString(),
      status: consultation.status,
      profile: consultation.profile || {},
      sessions: (consultation.sessions || []).map(s => ({
        sessionNumber: s.sessionNumber,
        sessionId: s.sessionId,
        summary: s.summary ? '[已生成]' : '',
        endedAt: s.endedAt
      })),
      currentSessionNumber: (consultation.sessions || []).length + 1
    };
    return success(res, out);
  } catch (err) {
    return serverError(res, err);
  }
});

/** POST /api/psych-consultation/get-or-create - 获取或创建（前端入口用） */
router.post('/get-or-create', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const db = getDB();

    let consultation = await db.collection(COLLECTION).findOne(
      { accountId: ownerId, status: 'ongoing' },
      { sort: { createdAt: -1 } }
    );

    if (!consultation) {
      const now = Date.now();
      const doc = {
        accountId: ownerId,
        status: 'ongoing',
        title: '',
        profile: {},
        sessions: [],
        createdAt: now,
        updatedAt: now
      };
      const result = await db.collection(COLLECTION).insertOne(doc);
      consultation = { _id: result.insertedId, ...doc };
    }

    const sessions = consultation.sessions || [];
    const currentSessionNumber = sessions.length + 1;

    return success(res, {
      consultationId: consultation._id.toString(),
      currentSessionNumber
    });
  } catch (err) {
    return serverError(res, err);
  }
});

/** GET /api/psych-consultation/list - 获取咨询列表（心理档案页用） */
router.get('/list', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const limit = Math.min(Number(req.query.limit) || 20, 50);
    const db = getDB();

    const list = await db.collection(COLLECTION)
      .find({ accountId: ownerId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();

    const out = list.map(c => ({
      _id: c._id.toString(),
      consultationId: c._id.toString(),
      status: c.status,
      title: c.title || '',
      profile: c.profile || {},
      sessions: (c.sessions || []).map(s => ({
        ...s,
        _id: s.sessionId,
        id: s.sessionId,
        ended: !!s.endedAt,
        createTime: s.createTime || s.endedAt
      })),
      projectEvaluation: c.projectEvaluation || '',
      createdAt: c.createdAt,
      updatedAt: c.updatedAt
    }));

    return success(res, out);
  } catch (err) {
    return serverError(res, err);
  }
});

/** POST /api/psych-consultation/:id/end - 结束整个项目 */
router.post('/:id/end', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const id = req.params.id;
    const db = getDB();

    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return fail(res, '咨询不存在', 404);
    }

    const consultation = await db.collection(COLLECTION).findOne({
      _id: new ObjectId(id),
      accountId: ownerId
    });

    if (!consultation) {
      return fail(res, '咨询不存在', 404);
    }

    const now = Date.now();
    const update = { status: 'done', updatedAt: now };

    // 生成项目评价（至少有一次已结束的对话摘要时）
    const hasSummary = (consultation.sessions || []).some(s => s.summary);
    if (hasSummary) {
      const projectEvaluation = await generateProjectEvaluation(consultation);
      if (projectEvaluation) {
        update.projectEvaluation = projectEvaluation;
      }
    }

    await db.collection(COLLECTION).updateOne(
      { _id: new ObjectId(id), accountId: ownerId },
      { $set: update }
    );

    return success(res, { ok: true });
  } catch (err) {
    return serverError(res, err);
  }
});

/** PUT /api/psych-consultation/:id - 更新项目（如 status） */
router.put('/:id', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const id = req.params.id;
    const { status } = req.body || {};
    const db = getDB();

    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return fail(res, '咨询不存在', 404);
    }

    const update = { updatedAt: Date.now() };
    if (status === 'done' || status === 'completed') {
      update.status = 'done';
      const consultation = await db.collection(COLLECTION).findOne({
        _id: new ObjectId(id),
        accountId: ownerId
      });
      if (consultation && !consultation.projectEvaluation) {
        const hasSummary = (consultation.sessions || []).some(s => s.summary);
        if (hasSummary) {
          const projectEvaluation = await generateProjectEvaluation(consultation);
          if (projectEvaluation) update.projectEvaluation = projectEvaluation;
        }
      }
    }

    const result = await db.collection(COLLECTION).updateOne(
      { _id: new ObjectId(id), accountId: ownerId },
      { $set: update }
    );

    if (result.matchedCount === 0) {
      return fail(res, '咨询不存在', 404);
    }

    return success(res, { ok: true });
  } catch (err) {
    return serverError(res, err);
  }
});

/** GET /api/psych-consultation/:id/session/:sessionId - 获取会话详情（含消息） */
router.get('/:id/session/:sessionId', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const id = req.params.id;
    const sessionId = req.params.sessionId;
    const db = getDB();

    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return fail(res, '咨询不存在', 404);
    }

    const consultation = await db.collection(COLLECTION).findOne({
      _id: new ObjectId(id),
      accountId: ownerId
    });

    if (!consultation) {
      return fail(res, '咨询不存在', 404);
    }

    const sessions = consultation.sessions || [];
    const sess = sessions.find(s => s.sessionId === sessionId);
    if (!sess) {
      return fail(res, '会话不存在', 404);
    }

    const messages = await db.collection('ai_chat_messages')
      .find({ sessionId, ownerId })
      .sort({ createTime: 1 })
      .toArray();

    const updated = await db.collection(COLLECTION).findOne({ _id: new ObjectId(id) });
    let mentalProfile = null;
    try {
      const profileDoc = await db.collection('mental_health_profiles').findOne({ accountId: ownerId });
      if (profileDoc && profileDoc.data) mentalProfile = profileDoc.data;
    } catch (_) {}
    const consultationContext = buildConsultationContext(updated, null, mentalProfile);

    return success(res, {
      sessionTitle: sess.title || '',
      messages: messages.map(m => ({
        _id: m._id.toString(),
        role: m.role,
        content: m.content || '',
        imageUrl: m.imageUrl,
        type: m.type,
        createTime: m.createTime
      })),
      consultationContext,
      ended: !!sess.endedAt
    });
  } catch (err) {
    return serverError(res, err);
  }
});

/** DELETE /api/psych-consultation/:id/session/:sessionId - 删除单个会话 */
router.delete('/:id/session/:sessionId', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const id = req.params.id;
    const sessionId = req.params.sessionId;
    const db = getDB();

    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return fail(res, '咨询不存在', 404);
    }

    const consultation = await db.collection(COLLECTION).findOne({
      _id: new ObjectId(id),
      accountId: ownerId
    });

    if (!consultation) {
      return fail(res, '咨询不存在', 404);
    }

    const sessions = consultation.sessions || [];
    const sessionIndex = sessions.findIndex(s => s.sessionId === sessionId);
    if (sessionIndex < 0) {
      return fail(res, '会话不存在', 404);
    }

    const newSessions = sessions.filter((_, i) => i !== sessionIndex);
    await db.collection(COLLECTION).updateOne(
      { _id: new ObjectId(id) },
      { $set: { sessions: newSessions, updatedAt: Date.now() } }
    );

    await db.collection('ai_chat_messages').deleteMany({ sessionId, ownerId });

    return success(res, { ok: true });
  } catch (err) {
    return serverError(res, err);
  }
});

/** DELETE /api/psych-consultation/:id - 删除整个项目 */
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const id = req.params.id;
    const db = getDB();

    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return fail(res, '咨询不存在', 404);
    }

    const consultation = await db.collection(COLLECTION).findOne({
      _id: new ObjectId(id),
      accountId: ownerId
    });

    if (!consultation) {
      return fail(res, '咨询不存在', 404);
    }

    const sessions = consultation.sessions || [];
    for (const s of sessions) {
      if (s.sessionId) {
        await db.collection('ai_chat_messages').deleteMany({ sessionId: s.sessionId, ownerId });
      }
    }

    await db.collection(COLLECTION).deleteOne({ _id: new ObjectId(id), accountId: ownerId });

    return success(res, { ok: true });
  } catch (err) {
    return serverError(res, err);
  }
});

/** GET /api/psych-consultation/:id - 获取咨询详情 */
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const id = req.params.id;
    const db = getDB();

    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return fail(res, '咨询不存在', 404);
    }

    const consultation = await db.collection(COLLECTION).findOne({
      _id: new ObjectId(id),
      accountId: ownerId
    });

    if (!consultation) {
      return fail(res, '咨询不存在', 404);
    }

    const sessions = (consultation.sessions || []).map(s => ({
      ...s,
      _id: s.sessionId,
      id: s.sessionId,
      ended: !!s.endedAt,
      createTime: s.createTime || s.endedAt
    }));
    const out = {
      consultationId: consultation._id.toString(),
      status: consultation.status,
      title: consultation.title || '',
      profile: consultation.profile || {},
      sessions,
      projectEvaluation: consultation.projectEvaluation || '',
      createdAt: consultation.createdAt,
      updatedAt: consultation.updatedAt
    };
    return success(res, out);
  } catch (err) {
    return serverError(res, err);
  }
});

/** POST /api/psych-consultation/:id/session/start - 开始第 N 次会话 */
router.post('/:id/session/start', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const id = req.params.id;
    const { reportContext } = req.body || {};
    const db = getDB();

    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return fail(res, '咨询不存在', 404);
    }

    const consultation = await db.collection(COLLECTION).findOne({
      _id: new ObjectId(id),
      accountId: ownerId
    });

    if (!consultation) {
      return fail(res, '咨询不存在', 404);
    }

    if (consultation.status !== 'ongoing') {
      return fail(res, '该咨询已结束');
    }

    const sessions = consultation.sessions || [];
    const sessionNumber = sessions.length + 1;
    const sessionId = generateSessionId();

    const now = Date.now();
    const newSession = {
      sessionNumber,
      sessionId,
      title: '',
      summary: null,
      phase: null,
      endedAt: null,
      createTime: now
    };

    await db.collection(COLLECTION).updateOne(
      { _id: new ObjectId(id) },
      {
        $push: { sessions: newSession },
        $set: { updatedAt: Date.now() }
      }
    );

    const updated = await db.collection(COLLECTION).findOne({ _id: new ObjectId(id) });

    // 获取用户心理健康档案（若有）并入 consultationContext
    let mentalProfile = null;
    try {
      const profileDoc = await db.collection('mental_health_profiles').findOne({ accountId: ownerId });
      if (profileDoc && profileDoc.data) {
        mentalProfile = profileDoc.data;
      }
    } catch (_) {}

    const consultationContext = buildConsultationContext(updated, reportContext, mentalProfile);

    return success(res, {
      sessionId,
      sessionNumber,
      consultationContext,
      agentId: 'counselor'
    });
  } catch (err) {
    return serverError(res, err);
  }
});

/** POST /api/psych-consultation/:id/session/:sessionId/end - 结束本次会话 */
router.post('/:id/session/:sessionId/end', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const id = req.params.id;
    const sessionId = req.params.sessionId;
    const { messages } = req.body || {};
    const db = getDB();

    if (!/^[a-f0-9]{24}$/i.test(id)) {
      return fail(res, '咨询不存在', 404);
    }

    const consultation = await db.collection(COLLECTION).findOne({
      _id: new ObjectId(id),
      accountId: ownerId
    });

    if (!consultation) {
      return fail(res, '咨询不存在', 404);
    }

    const sessions = consultation.sessions || [];
    const sessionIndex = sessions.findIndex(s => s.sessionId === sessionId);
    if (sessionIndex < 0) {
      return fail(res, '会话不存在');
    }

    const summaryResult = await generateSessionSummary(messages || []);
    const summary = summaryResult.summary || '(无摘要)';

    const profileUpdate = {};
    const str = (v) => (v && String(v).trim()) || '';
    if (str(summaryResult.pastHistory)) profileUpdate['profile.pastHistory'] = str(summaryResult.pastHistory);
    if (str(summaryResult.currentConcerns)) profileUpdate['profile.currentConcerns'] = str(summaryResult.currentConcerns);
    if (str(summaryResult.severity)) profileUpdate['profile.severity'] = str(summaryResult.severity);
    if (str(summaryResult.duration)) profileUpdate['profile.duration'] = str(summaryResult.duration);
    if (str(summaryResult.goals)) profileUpdate['profile.goals'] = str(summaryResult.goals);
    if (str(summaryResult.riskLevel)) profileUpdate['profile.riskLevel'] = str(summaryResult.riskLevel);

    const now = Date.now();
    const updateOp = {
      [`sessions.${sessionIndex}.summary`]: summary,
      [`sessions.${sessionIndex}.endedAt`]: now,
      updatedAt: now
    };
    Object.assign(updateOp, profileUpdate);

    // 获取对话消息（优先前端传来的，其次从 DB 查询）
    let msgsForTitle = messages;
    if (!msgsForTitle || msgsForTitle.length === 0) {
      const dbMsgs = await db.collection('ai_chat_messages')
        .find({ sessionId, ownerId })
        .sort({ createTime: 1 })
        .toArray();
      msgsForTitle = dbMsgs;
    }

    // 每次对话结束都生成对话标题
    if (msgsForTitle && msgsForTitle.length > 0) {
      const sessionTitle = await generateTitle(msgsForTitle, 'session');
      if (sessionTitle) {
        updateOp[`sessions.${sessionIndex}.title`] = sessionTitle;
      }
    }

    // 项目尚无标题时，AI 自动生成项目标题
    if (!consultation.title) {
      if (msgsForTitle && msgsForTitle.length > 0) {
        const projectTitle = await generateTitle(msgsForTitle, 'project');
        if (projectTitle) {
          updateOp.title = projectTitle;
        }
      }
    }

    await db.collection(COLLECTION).updateOne(
      { _id: new ObjectId(id) },
      { $set: updateOp }
    );

    const updated = await db.collection(COLLECTION).findOne({ _id: new ObjectId(id) });
    return success(res, {
      consultationId: updated._id.toString(),
      status: updated.status,
      title: updated.title || '',
      profile: updated.profile || {},
      sessions: updated.sessions || []
    });
  } catch (err) {
    return serverError(res, err);
  }
});

/** POST /api/psych-consultation/:id/summarize - 生成摘要（供内部或前端主动调用） */
router.post('/:id/summarize', requireAuth, async (req, res) => {
  try {
    const ownerId = req.userId;
    const id = req.params.id;
    const { sessionId, messages } = req.body || {};
    const db = getDB();

    if (!/^[a-f0-9]{24}$/i.test(id) || !sessionId || !Array.isArray(messages)) {
      return fail(res, '参数错误');
    }

    const consultation = await db.collection(COLLECTION).findOne({
      _id: new ObjectId(id),
      accountId: ownerId
    });

    if (!consultation) {
      return fail(res, '咨询不存在', 404);
    }

    const sessions = consultation.sessions || [];
    const sessionIndex = sessions.findIndex(s => s.sessionId === sessionId);
    if (sessionIndex < 0) {
      return fail(res, '会话不存在');
    }

    const summaryResult = await generateSessionSummary(messages);
    const summary = summaryResult.summary || '(无摘要)';

    const profileUpdate = {};
    const str = (v) => (v && String(v).trim()) || '';
    if (str(summaryResult.pastHistory)) profileUpdate['profile.pastHistory'] = str(summaryResult.pastHistory);
    if (str(summaryResult.currentConcerns)) profileUpdate['profile.currentConcerns'] = str(summaryResult.currentConcerns);
    if (str(summaryResult.severity)) profileUpdate['profile.severity'] = str(summaryResult.severity);
    if (str(summaryResult.duration)) profileUpdate['profile.duration'] = str(summaryResult.duration);
    if (str(summaryResult.goals)) profileUpdate['profile.goals'] = str(summaryResult.goals);
    if (str(summaryResult.riskLevel)) profileUpdate['profile.riskLevel'] = str(summaryResult.riskLevel);

    const now = Date.now();
    const updateOp = {
      [`sessions.${sessionIndex}.summary`]: summary,
      [`sessions.${sessionIndex}.endedAt`]: now,
      updatedAt: now
    };
    Object.assign(updateOp, profileUpdate);

    await db.collection(COLLECTION).updateOne(
      { _id: new ObjectId(id) },
      { $set: updateOp }
    );

    const updated = await db.collection(COLLECTION).findOne({ _id: new ObjectId(id) });
    return success(res, {
      consultationId: updated._id.toString(),
      profile: updated.profile || {},
      sessions: updated.sessions || []
    });
  } catch (err) {
    return serverError(res, err);
  }
});

module.exports = router;
