const jwt = require('jsonwebtoken');
const { httpError } = require('../utils');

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

// Gắn req.user nếu có token hợp lệ, không có thì bỏ qua (cho phép khách vãng lai đặt hàng)
const optionalAuth = (req, _res, next) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  try { req.user = jwt.verify(token, SECRET); } catch { /* guest */ }
  next();
};

const requireAdmin = [
  requireAuth,
  (req, _res, next) =>
    req.user.role === 'admin' ? next() : next(httpError(403, 'Không đủ quyền')),
];

module.exports = { sign, requireAuth, optionalAuth, requireAdmin };
