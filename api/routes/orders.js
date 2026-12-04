const router = require('express').Router();
const db = require('../db');
const { requireAuth, requireAdmin, optionalAuth } = require('../middleware/auth');
const { orderLimiter } = require('../middleware/rateLimit');
const { httpError } = require('../utils');

const PHONE_RE = /^(0|\+84)\d{9,10}$/;
const TRANSITIONS = {
  moi: ['dang_giao', 'huy'],
  dang_giao: ['hoan_thanh', 'huy'],
  hoan_thanh: [],
  huy: [],
};

const withItems = (order) =>
  order && { ...order, items: db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id) };

const createOrder = db.transaction((userId, { customer_name, phone, address }, items, idempotencyKey) => {
  const dec = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
  const getP = db.prepare('SELECT id, name, price, sale_price, stock FROM products WHERE id = ? AND is_active = 1');
  const logStock = db.prepare(
    'INSERT INTO stock_logs (product_id, change, reason, order_id) VALUES (?, ?, ?, ?)');

  const lines = items.map(({ product_id, qty }) => {
    const p = getP.get(product_id);
    if (!p) throw httpError(404, `Sản phẩm #${product_id} không tồn tại`);
    if (!dec.run(qty, p.id, qty).changes)
      throw httpError(409, `"${p.name}" chỉ còn ${p.stock} sản phẩm`);
    return { product_id: p.id, name: p.name, qty, unit_price: p.sale_price ?? p.price };
  });

  const total = lines.reduce((s, l) => s + l.qty * l.unit_price, 0);
  const { lastInsertRowid: id } = db
    .prepare('INSERT INTO orders (user_id, customer_name, phone, address, total) VALUES (?, ?, ?, ?, ?)')
    .run(userId, customer_name, phone, address, total);
  const insItem = db.prepare(
    'INSERT INTO order_items (order_id, product_id, name, qty, unit_price) VALUES (?, ?, ?, ?, ?)');
  lines.forEach((l) => {
    insItem.run(id, l.product_id, l.name, l.qty, l.unit_price);
    logStock.run(l.product_id, -l.qty, 'dat_hang', id);
  });
  if (idempotencyKey) {
    db.prepare('INSERT INTO idempotency_keys (key, order_id) VALUES (?, ?)').run(idempotencyKey, id);
  }
  return id;
});

const changeStatus = db.transaction((id, next) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!o) throw httpError(404, 'Không tìm thấy đơn hàng');
  if (!TRANSITIONS[o.status].includes(next))
    throw httpError(400, `Không thể chuyển từ "${o.status}" sang "${next}"`);
  if (next === 'huy') {
    const logStock = db.prepare(
      'INSERT INTO stock_logs (product_id, change, reason, order_id) VALUES (?, ?, ?, ?)');
    db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ?').all(id)
      .forEach((i) => {
        db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(i.qty, i.product_id);
        logStock.run(i.product_id, i.qty, 'huy_don', id);
      });
  }
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(next, id);
});

router.post('/', orderLimiter, optionalAuth, (req, res, next) => {
  const { customer_name, phone, address, items } = req.body;
  if (!customer_name?.trim() || !address?.trim() || !PHONE_RE.test(phone || ''))
    return next(httpError(400, 'Thiếu tên, địa chỉ hoặc số điện thoại không hợp lệ'));
  if (!Array.isArray(items) || !items.length)
    return next(httpError(400, 'Giỏ hàng trống'));

  const idempotencyKey = req.headers['idempotency-key'] || null;
  if (idempotencyKey) {
    const seen = db.prepare('SELECT order_id FROM idempotency_keys WHERE key = ?').get(idempotencyKey);
    if (seen) return res.status(200).json(withItems(db.prepare('SELECT * FROM orders WHERE id = ?').get(seen.order_id)));
  }

  const merged = new Map();
  for (const it of items) {
    const pid = Number(it.product_id), qty = Number(it.qty);
    if (!Number.isInteger(pid) || !Number.isInteger(qty) || qty < 1 || qty > 999)
      return next(httpError(400, 'Sản phẩm hoặc số lượng không hợp lệ'));
    merged.set(pid, (merged.get(pid) || 0) + qty);
  }
  try {
    const id = createOrder(req.user?.id ?? null, { customer_name, phone, address },
      [...merged].map(([product_id, qty]) => ({ product_id, qty })), idempotencyKey);
    res.status(201).json(withItems(db.prepare('SELECT * FROM orders WHERE id = ?').get(id)));
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_PRIMARYKEY' && idempotencyKey) {
      const seen = db.prepare('SELECT order_id FROM idempotency_keys WHERE key = ?').get(idempotencyKey);
      if (seen) return res.status(200).json(withItems(db.prepare('SELECT * FROM orders WHERE id = ?').get(seen.order_id)));
    }
    next(e);
  }
});

router.get('/mine', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.json(rows.map(withItems));
});

router.get('/stats', requireAdmin, (_req, res) => {
  const one = (sql) => db.prepare(sql).get();
  res.json({
    total_orders: one('SELECT COUNT(*) AS n FROM orders').n,
    revenue: one("SELECT COALESCE(SUM(total), 0) AS n FROM orders WHERE status = 'hoan_thanh'").n,
    by_status: db.prepare('SELECT status, COUNT(*) AS count FROM orders GROUP BY status').all(),
    low_stock: db.prepare(
      'SELECT id, name, stock FROM products WHERE is_active = 1 AND stock <= 5 ORDER BY stock').all(),
  });
});

router.get('/', requireAdmin, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
  const where = req.query.status ? 'WHERE status = ?' : '';
  const params = req.query.status ? [req.query.status] : [];
  const total = db.prepare(`SELECT COUNT(*) AS n FROM orders ${where}`).get(...params).n;
  const items = db
    .prepare(`SELECT * FROM orders ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, (page - 1) * limit);
  res.json({ items, total, page, pages: Math.ceil(total / limit) });
});

router.get('/:id', requireAuth, (req, res, next) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return next(httpError(404, 'Không tìm thấy đơn hàng'));
  if (req.user.role !== 'admin' && o.user_id !== req.user.id) return next(httpError(403, 'Không đủ quyền'));
  res.json(withItems(o));
});

router.patch('/:id/status', requireAdmin, (req, res, next) => {
  try {
    changeStatus(req.params.id, req.body.status);
    res.json(withItems(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id)));
  } catch (e) { next(e); }
});

module.exports = router;