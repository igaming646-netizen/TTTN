const router = require('express').Router();
const crypto = require('crypto');
const db = require('../db');
const { requireAuth, requireAdmin, optionalAuth } = require('../middleware/auth');
const { orderLimiter } = require('../middleware/rateLimit');
const { httpError } = require('../utils');

const PHONE_RE = /^(0|\+84)\d{9,10}$/;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{16,128}$/;
const GUEST_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;
const TRANSITIONS = {
  moi: ['dang_giao', 'huy'],
  dang_giao: ['hoan_thanh', 'huy'],
  hoan_thanh: [],
  huy: [],
};

const withItems = (order) =>
  order && { ...order, items: db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id) };

const createOrder = db.transaction((userId, customer, items, idempotencyKey, ownerKey, requestHash) => {
  // Kiểm tra khóa bên trong transaction để tránh hai request đồng thời cùng tạo đơn.
  const seen = db.prepare(
    'SELECT order_id, owner_key, request_hash FROM idempotency_keys WHERE key = ?'
  ).get(idempotencyKey);

  if (seen) {
    if (seen.owner_key !== ownerKey || seen.request_hash !== requestHash) {
      throw httpError(409, 'Idempotency-Key đã được sử dụng cho yêu cầu khác. Hãy tạo yêu cầu đặt hàng mới.');
    }
    return { id: seen.order_id, replayed: true };
  }

  const dec = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
  const getP = db.prepare('SELECT id, name, price, sale_price, stock FROM products WHERE id = ? AND is_active = 1');
  const logStock = db.prepare(
    'INSERT INTO stock_logs (product_id, change, reason, order_id, changed_by, stock_before, stock_after) VALUES (?, ?, ?, ?, ?, ?, ?)');

  const lines = items.map(({ product_id, qty, expected_unit_price }) => {
    const p = getP.get(product_id);
    if (!p) throw httpError(404, 'Sản phẩm không tồn tại');
    const unitPrice = p.sale_price ?? p.price;
    if (expected_unit_price != null && expected_unit_price !== unitPrice) {
      throw httpError(409, 'Giá sản phẩm đã thay đổi. Vui lòng cập nhật giỏ hàng rồi thử lại.');
    }
    if (!dec.run(qty, p.id, qty).changes)
      throw httpError(409, 'Sản phẩm không còn đủ tồn kho');
    return { product_id: p.id, name: p.name, qty, unit_price: unitPrice };
  });

  const total = lines.reduce((sum, line) => sum + line.qty * line.unit_price, 0);
  if (!Number.isSafeInteger(total)) {
    throw httpError(400, 'Tổng tiền đơn hàng vượt giới hạn an toàn');
  }
  const { lastInsertRowid: id } = db
    .prepare('INSERT INTO orders (user_id, customer_name, phone, address, total) VALUES (?, ?, ?, ?, ?)')
    .run(userId, customer.customer_name, customer.phone, customer.address, total);
  const insItem = db.prepare(
    'INSERT INTO order_items (order_id, product_id, name, qty, unit_price) VALUES (?, ?, ?, ?, ?)');
  lines.forEach((line) => {
    insItem.run(id, line.product_id, line.name, line.qty, line.unit_price);
    const current = getP.get(line.product_id);
    logStock.run(line.product_id, -line.qty, 'dat_hang', id, userId, current.stock + line.qty, current.stock);
  });

  db.prepare(
    'INSERT INTO idempotency_keys (key, order_id, owner_key, request_hash) VALUES (?, ?, ?, ?)'
  ).run(idempotencyKey, id, ownerKey, requestHash);

  return { id, replayed: false };
});

// BEGIN IMMEDIATE tuần tự hóa việc kiểm tra khóa và tạo đơn giữa các request/connection.
const createOrderImmediate = createOrder.immediate;

const changeStatus = db.transaction((id, next, changedBy) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!o) throw httpError(404, 'Không tìm thấy đơn hàng');
  if (!TRANSITIONS[o.status].includes(next))
    throw httpError(400, `Không thể chuyển từ "${o.status}" sang "${next}"`);
  if (next === 'huy') {
    const logStock = db.prepare(
      'INSERT INTO stock_logs (product_id, change, reason, order_id, changed_by, stock_before, stock_after) VALUES (?, ?, ?, ?, ?, ?, ?)');
    db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ?').all(id)
      .forEach((item) => {
        // Đơn cũ có thể tham chiếu sản phẩm đã bị xóa trước khi có quy tắc lưu lịch sử.
        // Khi product_id đã NULL, không còn bản ghi kho hợp lệ để hoàn; vẫn cho phép hủy đơn.
        if (item.product_id == null) return;
        const current = db.prepare('SELECT stock FROM products WHERE id = ?').get(item.product_id);
        if (!current) throw httpError(409, 'Không thể hoàn kho vì sản phẩm không còn tồn tại');
        const stockAfter = current.stock + item.qty;
        if (!Number.isSafeInteger(stockAfter)) {
          throw httpError(409, 'Không thể hoàn kho vì số lượng tồn vượt giới hạn an toàn');
        }
        db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(stockAfter, item.product_id);
        logStock.run(item.product_id, item.qty, 'huy_don', id, changedBy, current.stock, stockAfter);
      });
  }
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(next, id);
});
const changeStatusImmediate = changeStatus.immediate;

router.post('/', orderLimiter, optionalAuth, (req, res, next) => {
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body
    : {};
  const customer = {
    customer_name: typeof body.customer_name === 'string' ? body.customer_name.trim() : '',
    phone: typeof body.phone === 'string' ? body.phone.trim() : '',
    address: typeof body.address === 'string' ? body.address.trim() : '',
  };
  const { items } = body;

  if (!customer.customer_name || customer.customer_name.length > 120 ||
      !customer.address || customer.address.length > 500 || !PHONE_RE.test(customer.phone))
    return next(httpError(400, 'Tên tối đa 120 ký tự, địa chỉ tối đa 500 ký tự và số điện thoại phải hợp lệ'));
  if (!Array.isArray(items) || !items.length)
    return next(httpError(400, 'Giỏ hàng trống'));
  if (items.length > 100)
    return next(httpError(400, 'Mỗi đơn hàng không được có quá 100 dòng sản phẩm'));

  const idempotencyKey = req.get('Idempotency-Key');
  if (!idempotencyKey || !IDEMPOTENCY_KEY_RE.test(idempotencyKey))
    return next(httpError(400, 'Thiếu hoặc sai định dạng Idempotency-Key'));

  let ownerKey;
  if (req.user?.id != null) {
    ownerKey = `user:${req.user.id}`;
  } else {
    const guestId = req.get('X-Guest-Id') || '';
    if (!GUEST_ID_RE.test(guestId))
      return next(httpError(400, 'Thiếu hoặc sai định dạng X-Guest-Id cho khách vãng lai'));
    ownerKey = `guest:${guestId}`;
  }

  const merged = new Map();
  for (const item of items) {
    const productId = Number(item.product_id);
    const qty = Number(item.qty);
    const expectedPrice = item.expected_unit_price == null ? null : Number(item.expected_unit_price);
    if (!Number.isSafeInteger(productId) || productId < 1 || !Number.isSafeInteger(qty) || qty < 1 ||
        (expectedPrice != null && (!Number.isSafeInteger(expectedPrice) || expectedPrice < 0)))
      return next(httpError(400, 'Sản phẩm, số lượng hoặc giá xác nhận không hợp lệ'));
    const previous = merged.get(productId);
    if (previous && previous.expected_unit_price !== expectedPrice)
      return next(httpError(400, 'Các dòng trùng sản phẩm phải có cùng giá xác nhận'));
    const mergedQty = (previous?.qty || 0) + qty;
    if (mergedQty > 999)
      return next(httpError(400, 'Tổng số lượng của một sản phẩm không được vượt quá 999'));
    merged.set(productId, { qty: mergedQty, expected_unit_price: expectedPrice });
  }

  const normalizedItems = [...merged]
    .map(([product_id, value]) => ({ product_id, ...value }))
    .sort((a, b) => a.product_id - b.product_id);
  const requestHash = crypto.createHash('sha256')
    .update(JSON.stringify({ ...customer, items: normalizedItems }))
    .digest('hex');

  try {
    const result = createOrderImmediate(
      req.user?.id ?? null, customer, normalizedItems,
      idempotencyKey, ownerKey, requestHash
    );
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(result.id);
    return res.status(result.replayed ? 200 : 201).json(withItems(order));
  } catch (error) {
    return next(error);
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
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return next(httpError(404, 'Không tìm thấy đơn hàng'));
  if (req.user.role !== 'admin' && order.user_id !== req.user.id)
    return next(httpError(403, 'Không đủ quyền'));
  res.json(withItems(order));
});

router.patch('/:id/status', requireAdmin, (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {};
    changeStatusImmediate(req.params.id, body.status, req.user.id);
    res.json(withItems(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id)));
  } catch (error) {
    next(error);
  }
});

module.exports = router;
