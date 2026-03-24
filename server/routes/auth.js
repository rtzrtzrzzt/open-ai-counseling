/**
 * 邮箱 + 密码注册与登录（无短信、无微信）
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const { ObjectId } = require('mongodb');
const { getDB } = require('../config/db');
const { success, fail, serverError } = require('../utils/response');
const { signToken, requireAuth } = require('../middleware/auth');

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeUser(doc) {
  if (!doc) return null;
  return {
    _id: doc._id.toString(),
    email: doc.email || '',
    name: doc.name || '',
    createTime: doc.createTime
  };
}

/** POST /api/auth/register */
router.post('/register', async (req, res) => {
  try {
    const email = String((req.body && req.body.email) || '')
      .trim()
      .toLowerCase();
    const password = String((req.body && req.body.password) || '');
    const name = String((req.body && req.body.name) || '用户').trim().slice(0, 40);

    if (!EMAIL_RE.test(email)) {
      return fail(res, '邮箱格式不正确');
    }
    if (password.length < 8) {
      return fail(res, '密码至少 8 位');
    }

    const db = getDB();
    const exist = await db.collection('users').findOne({ email });
    if (exist) {
      return fail(res, '该邮箱已注册');
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const now = Date.now();
    const result = await db.collection('users').insertOne({
      email,
      passwordHash,
      name,
      createTime: now,
      updateTime: now
    });
    const userId = result.insertedId.toString();
    const token = signToken({ userId, email, role: 'user', roles: ['user'] });
    const userInfo = sanitizeUser({ _id: result.insertedId, email, name, createTime: now });

    return success(res, { token, userInfo }, '注册成功');
  } catch (err) {
    return serverError(res, err);
  }
});

/** POST /api/auth/login */
router.post('/login', async (req, res) => {
  try {
    const email = String((req.body && req.body.email) || '')
      .trim()
      .toLowerCase();
    const password = String((req.body && req.body.password) || '');

    if (!email || !password) {
      return fail(res, '请输入邮箱和密码');
    }

    const db = getDB();
    const user = await db.collection('users').findOne({ email });
    if (!user || !user.passwordHash) {
      return fail(res, '邮箱或密码错误', 401);
    }

    const match = await bcrypt.compare(password, user.passwordHash);
    if (!match) {
      return fail(res, '邮箱或密码错误', 401);
    }

    const userId = user._id.toString();
    const token = signToken({
      userId,
      email: user.email,
      role: 'user',
      roles: ['user']
    });
    const userInfo = sanitizeUser(user);

    return success(res, { token, userInfo }, '登录成功');
  } catch (err) {
    return serverError(res, err);
  }
});

/** GET /api/auth/me */
router.get('/me', requireAuth, async (req, res) => {
  try {
    const db = getDB();
    const user = await db.collection('users').findOne({
      _id: new ObjectId(req.userId)
    });
    if (!user) {
      return fail(res, '用户不存在', 401);
    }
    return success(res, sanitizeUser(user));
  } catch (err) {
    return serverError(res, err);
  }
});

module.exports = router;
