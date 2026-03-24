/**
 * JWT：邮箱注册用户，payload 含 userId（与 Mongo users._id 字符串一致）
 */
const jwt = require('jsonwebtoken');
const { fail } = require('../utils/response');

const JWT_SECRET = process.env.JWT_SECRET || 'open_ai_counseling_dev_secret_change_me';

function signToken(payload) {
  const { userId, email, role = 'user', roles } = payload;
  const finalRoles = Array.isArray(roles) ? roles : role ? [role] : ['user'];
  return jwt.sign(
    { userId, email: email || '', role: finalRoles[0], roles: finalRoles },
    JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return fail(res, '请先登录', 401);
  }
  const token = authHeader.slice(7);
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.userId;
    req.userEmail = decoded.email || '';
    req.userRole = decoded.role || '';
    req.userRoles = Array.isArray(decoded.roles) ? decoded.roles : decoded.role ? [decoded.role] : [];
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return fail(res, '登录已过期，请重新登录', 401);
    }
    return fail(res, '无效的登录凭证', 401);
  }
}

module.exports = { signToken, requireAuth, JWT_SECRET };
