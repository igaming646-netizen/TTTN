const jwt = require('jsonwebtoken');
const db = require('../db');
const { httpError } = require('../utils');

if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  throw new Error('Thiếu biến môi trường JWT_SECRET khi chạy ở production. Đặt JWT_SECRET trước khi khởi động.');
}
const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

const sign = (user) =>
  jwt.sign({ id: user.id, role: user.role }, SECRET, { expiresIn: '7d' });

const verifyCurrentUser = (token) => {
  const payload = jwt.verify(token, SECRET);
  if (!Number.isSafeInteger(payload.id) || payload.id < 1) {
    throw new Error('Invalid token subject');
  }

  // Không tin role đã ký trong token mãi 7 ngày; lấy trạng thái tài khoản hiện tại.
  const current = db.prepare('SELECT id, role FROM users WHERE id = ?').get(payload.id);
  if (!current) throw new Error('User no longer exists');
  return { id: current.id, role: current.role };
};

const getBearerToken = (header) => {
  if (typeof header !== 'string') return '';
  const match = /^Bearer ([^\s]+)$/i.exec(header);
  return match?.[1] || '';
};

const requireAuth = (req, _res, next) => {
  try {
    const token = getBearerToken(req.headers.authorization);
    if (!token) throw new Error('Missing bearer token');
    req.user = verifyCurrentUser(token);
    next();
  } catch {
    next(httpError(401, 'Chưa đăng nhập hoặc token không hợp lệ'));
  }
};

const optionalAuth = (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header) return next();
  try {
    const token = getBearerToken(header);
    if (!token) throw new Error('Malformed bearer token');
    req.user = verifyCurrentUser(token);
    next();
  } catch {
    next(httpError(401, 'Token không hợp lệ hoặc đã hết hạn'));
  }
};

const requireAdmin = [
  requireAuth,
  (req, _res, next) =>
    req.user.role === 'admin' ? next() : next(httpError(403, 'Không đủ quyền')),
];

module.exports = { sign, requireAuth, optionalAuth, requireAdmin };
