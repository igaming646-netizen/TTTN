const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { sign } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');
const { httpError } = require('../utils');

router.use(authLimiter);

router.post('/register', (req, res, next) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password || password.length < 6)
    return next(httpError(400, 'Thiếu thông tin hoặc mật khẩu dưới 6 ký tự'));
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email))
    return next(httpError(409, 'Email đã tồn tại'));
  const info = db
    .prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
    .run(name, email, bcrypt.hashSync(password, 10));
  const user = { id: info.lastInsertRowid, name, email, role: 'khach' };
  res.status(201).json({ user, token: sign(user) });
});

router.post('/login', (req, res, next) => {
  const { email, password } = req.body;
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!u || !bcrypt.compareSync(password || '', u.password_hash))
    return next(httpError(401, 'Sai email hoặc mật khẩu'));
  const user = { id: u.id, name: u.name, email: u.email, role: u.role };
  res.json({ user, token: sign(user) });
});

module.exports = router;