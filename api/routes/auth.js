const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { sign } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');
const { httpError } = require('../utils');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const normalizeEmail = (value) => value.trim().toLowerCase();

router.use(authLimiter);

router.post('/register', (req, res, next) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const emailInput = typeof body.email === 'string' ? body.email.trim() : '';
  const password = body.password;

  if (!name || name.length > 120 || emailInput.length > 254 ||
      !EMAIL_RE.test(emailInput) || typeof password !== 'string' ||
      password.length < 6 || Buffer.byteLength(password, 'utf8') > 72) {
    return next(httpError(400, 'Thông tin đăng ký không hợp lệ. Mật khẩu phải từ 6 ký tự và tối đa 72 byte.'));
  }

  const email = normalizeEmail(emailInput);
  if (db.prepare('SELECT 1 FROM users WHERE lower(email) = ?').get(email)) {
    return next(httpError(409, 'Email đã tồn tại'));
  }

  try {
    const info = db
      .prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
      .run(name, email, bcrypt.hashSync(password, 10));
    const user = { id: Number(info.lastInsertRowid), name, email, role: 'khach' };
    res.status(201).json({ user, token: sign(user) });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return next(httpError(409, 'Email đã tồn tại'));
    }
    next(error);
  }
});

router.post('/login', (req, res, next) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const emailInput = typeof body.email === 'string' ? body.email.trim() : '';
  const password = body.password;
  if (!EMAIL_RE.test(emailInput) || typeof password !== 'string' ||
      Buffer.byteLength(password, 'utf8') > 72) {
    return next(httpError(401, 'Sai email hoặc mật khẩu'));
  }

  const email = normalizeEmail(emailInput);
  const u = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email);
  if (!u || !bcrypt.compareSync(password, u.password_hash)) {
    return next(httpError(401, 'Sai email hoặc mật khẩu'));
  }
  const user = { id: u.id, name: u.name, email: u.email, role: u.role };
  res.json({ user, token: sign(user) });
});

module.exports = router;
