const router = require('express').Router();
const crypto = require('crypto');
const db = require('../db');
const { requireAuth, requireAdmin, optionalAuth } = require('../middleware/auth');
const { orderLimiter } = require('../middleware/rateLimit');
const { httpError } = require('../utils');

const PHONE_RE = /^(0|\+84)\d{9,10}$/;
const TRANSITIONS = { moi: ['dang_giao', 'huy'], dang_giao: ['hoan_thanh', 'huy'], hoan_thanh: [], huy: [] };
const withItems = (order) => order && ({ ...order, items: db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id) });
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const ownerKey = (userId, phone) => userId ? `user:${userId}` : `guest:${sha256(phone)}`;
const requestHash = (name, phone, address, items) => sha256(JSON.stringify({
  customer_name: name.trim(), phone, address: address.trim(),
  items: [...items].sort((a, b) => a.product_id - b.product_id),
}));

const createOrder = db.transaction((userId, data, items, key, owner, fingerprint) => {
  const dec = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND is_active = 1 AND stock >= ?');
  const getP = db.prepare('SELECT id, name, price, sale_price, stock FROM products WHERE id = ? AND is_active = 1');
  const logStock = db.prepare('INSERT INTO stock_logs (product_id, change, reason, order_id) VALUES (?, ?, ?, ?)');
  const lines = items.map(({ product_id, qty }) => {
    const p = getP.get(product_id);
    if (!p) throw httpError(404, `Sản phẩm #${product_id} không tồn tại`);
    if (!dec.run(qty, p.id, qty).changes) throw httpError(409, `"${p.name}" không còn đủ hàng (tồn kho hiện tại: ${p.stock})`);
    return { product_id: p.id, name: p.name, qty, unit_price: p.sale_price ?? p.price };
  });
  const total = lines.reduce((sum, line) => sum + line.qty * line.unit_price, 0);
  const { lastInsertRowid: id } = db.prepare(
    'INSERT INTO orders (user_id, customer_name, phone, address, total) VALUES (?, ?, ?, ?, ?)'
  ).run(userId, data.customer_name.trim(), data.phone, data.address.trim(), total);
  const insItem = db.prepare('INSERT INTO order_items (order_id, product_id, name, qty, unit_price) VALUES (?, ?, ?, ?, ?)');
  for (const line of lines) {
    insItem.run(id, line.product_id, line.name, line.qty, line.unit_price);
    logStock.run(line.product_id, -line.qty, 'dat_hang', id);
  }
  if (key) db.prepare('INSERT INTO idempotency_keys (key, order_id, owner_key, request_hash) VALUES (?, ?, ?, ?)').run(key, id, owner, fingerprint);
  return id;
});

const changeStatus = db.transaction((id, next) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) throw httpError(404, 'Không tìm thấy đơn hàng');
  if (!TRANSITIONS[order.status]?.includes(next)) throw httpError(400, `Không thể chuyển từ "${order.status}" sang "${next}"`);
  if (next === 'huy') {
    const lines = db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ? AND product_id IS NOT NULL').all(id);
    const restore = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
    const log = db.prepare('INSERT INTO stock_logs (product_id, change, reason, order_id) VALUES (?, ?, ?, ?)');
    for (const line of lines) {
      restore.run(line.qty, line.product_id);
      log.run(line.product_id, line.qty, 'huy_don', id);
    }
  }
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(next, id);
});

router.post('/', orderLimiter, optionalAuth, (req, res, next) => {
  const { customer_name, phone, address, items } = req.body || {};
  if (typeof customer_name !== 'string' || !customer_name.trim() || typeof address !== 'string' || !address.trim() || !PHONE_RE.test(phone || ''))
    return next(httpError(400, 'Thiếu tên, địa chỉ hoặc số điện thoại không hợp lệ'));
  if (!Array.isArray(items) || !items.length) return next(httpError(400, 'Giỏ hàng trống'));
  const key = req.get('Idempotency-Key') || null;
  if (key && (key.length > 200 || key.length < 8)) return next(httpError(400, 'Idempotency-Key không hợp lệ'));
  const merged = new Map();
  for (const item of items) {
    const pid = Number(item.product_id), qty = Number(item.qty);
    if (!Number.isSafeInteger(pid) || pid < 1 || !Number.isSafeInteger(qty) || qty < 1 || qty > 999)
      return next(httpError(400, 'Sản phẩm hoặc số lượng không hợp lệ'));
    const sum = (merged.get(pid) || 0) + qty;
    if (sum > 999) return next(httpError(400, 'Tổng số lượng của mỗi sản phẩm không được vượt quá 999'));
    merged.set(pid, sum);
  }
  const normalized = [...merged].map(([product_id, qty]) => ({ product_id, qty }));
  const owner = ownerKey(req.user?.id ?? null, phone);
  const fingerprint = requestHash(customer_name, phone, address, normalized);
  if (key) {
    const existing = db.prepare(`SELECT k.owner_key, k.request_hash, o.* FROM idempotency_keys k JOIN orders o ON o.id=k.order_id WHERE k.key=?`).get(key);
    if (existing) {
      if (existing.owner_key !== owner || existing.request_hash !== fingerprint)
        return next(httpError(409, 'Idempotency-Key đã được sử dụng cho yêu cầu khác. Vui lòng tải lại trang thanh toán.'));
      return res.status(200).json(withItems(existing));
    }
  }
  try {
    const id = createOrder(req.user?.id ?? null, { customer_name, phone, address }, normalized, key, owner, fingerprint);
    return res.status(201).json(withItems(db.prepare('SELECT * FROM orders WHERE id=?').get(id)));
  } catch (error) {
    if (key && String(error.code || '').startsWith('SQLITE_CONSTRAINT')) {
      const existing = db.prepare(`SELECT k.owner_key, k.request_hash, o.* FROM idempotency_keys k JOIN orders o ON o.id=k.order_id WHERE k.key=?`).get(key);
      if (existing) {
        if (existing.owner_key !== owner || existing.request_hash !== fingerprint)
          return next(httpError(409, 'Idempotency-Key đã được sử dụng cho yêu cầu khác.'));
        return res.status(200).json(withItems(existing));
      }
    }
    return next(error);
  }
});

router.get('/mine', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC').all(req.user.id);
  res.json(rows.map(withItems));
});
router.get('/stats', requireAdmin, (_req, res) => {
  const one = (sql) => db.prepare(sql).get();
  res.json({ total_orders: one('SELECT COUNT(*) AS n FROM orders').n,
    revenue: one("SELECT COALESCE(SUM(total),0) AS n FROM orders WHERE status='hoan_thanh'").n,
    by_status: db.prepare('SELECT status,COUNT(*) AS count FROM orders GROUP BY status').all(),
    low_stock: db.prepare('SELECT id,name,stock FROM products WHERE is_active=1 AND stock<=5 ORDER BY stock').all() });
});
router.get('/', requireAdmin, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const where = req.query.status ? 'WHERE status=?' : '';
  const params = req.query.status ? [req.query.status] : [];
  const total = db.prepare(`SELECT COUNT(*) AS n FROM orders ${where}`).get(...params).n;
  const items = db.prepare(`SELECT * FROM orders ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, limit, (page - 1) * limit);
  res.json({ items, total, page, pages: Math.ceil(total / limit) });
});
router.get('/:id', requireAuth, (req, res, next) => {
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!order) return next(httpError(404, 'Không tìm thấy đơn hàng'));
  if (req.user.role !== 'admin' && order.user_id !== req.user.id) return next(httpError(403, 'Không đủ quyền'));
  res.json(withItems(order));
});
router.patch('/:id/status', requireAdmin, (req, res, next) => {
  try { changeStatus(req.params.id, req.body.status); res.json(withItems(db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id))); }
  catch (error) { next(error); }
});
module.exports = router;
