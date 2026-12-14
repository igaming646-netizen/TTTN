const jwt = require('jsonwebtoken');
const { httpError } = require('../utils');

if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  throw new Error('Thiếu biến môi trường JWT_SECRET khi chạy ở production. Đặt JWT_SECRET trước khi khởi động.');
}
const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

const sign = (user) =>
  jwt.sign({ id: user.id, role: user.role }, SECRET, { expiresIn: '7d' });

const requireAuth = (req, _res, next) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    next(httpError(401, 'Chưa đăng nhập hoặc token không hợp lệ'));
  }
};

const optionalAuth = (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header) return next();
  const token = header.replace('Bearer ', '');
  try {
    req.user = jwt.verify(token, SECRET);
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