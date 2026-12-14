const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-store-http-test-'));
process.env.DB_PATH = path.join(tempDir, 'test.db');
process.env.JWT_SECRET = 'integration-test-secret-only';

const db = require('../db');
const { sign } = require('../middleware/auth');
const adminId = Number(db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES ('Test Admin', 'admin@test.invalid', 'unused', 'admin')").run().lastInsertRowid);
const productId = Number(db.prepare("INSERT INTO products (name, slug, price, stock, is_active) VALUES ('Test Product', 'test-product', 100, 10, 1)").run().lastInsertRowid);
const ocopProductId = Number(db.prepare("INSERT INTO products (name, slug, price, stock, is_active, ocop_stars) VALUES ('OCOP Product', 'ocop-product', 150, 5, 1, 3)").run().lastInsertRowid);
const token = sign({ id: adminId, role: 'admin' });

const app = express();
app.use(express.json());
app.use('/api/products', require('../routes/products'));
app.use('/api/orders', require('../routes/orders'));
app.use('/api/categories', require('../routes/categories'));
app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
const server = app.listen(0);
const base = new Promise((resolve) => server.once('listening', () => resolve(`http://127.0.0.1:${server.address().port}/api`)));

async function request(pathname, { method = 'GET', body, headers = {} } = {}) {
  const url = `${await base}${pathname}`;
  const response = await fetch(url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, data: await response.json() };
}

const customer = { customer_name: 'Integration Buyer', phone: '0901234567', address: 'Test address', items: [{ product_id: productId, qty: 2 }] };
const guestHeaders = { 'Idempotency-Key': 'integration-order-key-0001', 'X-Guest-Id': 'guest-identity-123456' };
const adminHeaders = { Authorization: `Bearer ${token}` };

test('product listing can filter only active OCOP-certified products', async () => {
  const all = await request('/products?limit=100');
  assert.equal(all.status, 200);
  assert.ok(all.data.items.some((product) => product.id === productId));
  const filtered = await request('/products?ocop=1&limit=100');
  assert.equal(filtered.status, 200);
  assert.ok(filtered.data.items.length > 0);
  assert.ok(filtered.data.items.every((product) => product.ocop_stars >= 1 && product.ocop_stars <= 5));
  assert.ok(filtered.data.items.some((product) => product.id === ocopProductId));
  assert.ok(!filtered.data.items.some((product) => product.id === productId));
  assert.equal(filtered.data.total, filtered.data.items.length);
});

test('idempotency replays the same order without deducting stock twice', async () => {
  const first = await request('/orders', { method: 'POST', body: customer, headers: guestHeaders });
  assert.equal(first.status, 201);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(productId).stock, 8);
  const replay = await request('/orders', { method: 'POST', body: customer, headers: guestHeaders });
  assert.equal(replay.status, 200);
  assert.equal(replay.data.id, first.data.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM stock_logs WHERE reason = 'dat_hang'").get().n, 1);
});

test('idempotency rejects a changed payload and a different guest owner', async () => {
  const changed = await request('/orders', { method: 'POST', body: { ...customer, address: 'Different address' }, headers: guestHeaders });
  assert.equal(changed.status, 409);
  const otherOwner = await request('/orders', { method: 'POST', body: customer, headers: { ...guestHeaders, 'X-Guest-Id': 'guest-other-identity-123456' } });
  assert.equal(otherOwner.status, 409);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(productId).stock, 8);
});

test('quantity cap is checked after duplicate product lines are merged', async () => {
  const result = await request('/orders', {
    method: 'POST',
    body: { ...customer, items: [{ product_id: productId, qty: 600 }, { product_id: productId, qty: 400 }] },
    headers: { 'Idempotency-Key': 'integration-quantity-key-0001', 'X-Guest-Id': 'guest-identity-123456' },
  });
  assert.equal(result.status, 400);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(productId).stock, 8);
});

test('admin stock adjustment is audited and product PUT cannot overwrite stock', async () => {
  const adjusted = await request(`/products/${productId}/stock`, {
    method: 'PATCH', body: { delta: -3, reason: 'Kiem ke kho' }, headers: adminHeaders,
  });
  assert.equal(adjusted.status, 200);
  assert.equal(adjusted.data.stock, 5);
  const edited = await request(`/products/${productId}`, {
    method: 'PUT', body: { name: 'Renamed Product', price: 120 }, headers: adminHeaders,
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.stock, 5);
  const logs = await request(`/products/${productId}/stock-logs`, { headers: adminHeaders });
  assert.equal(logs.status, 200);
  assert.equal(logs.data.length, 2);
  assert.equal(logs.data[0].stock_before, 8);
  assert.equal(logs.data[0].stock_after, 5);
  assert.equal(logs.data[0].changed_by, adminId);
  assert.equal(logs.data[1].stock_before, 10);
  assert.equal(logs.data[1].stock_after, 8);
});

test('admin permissions follow the current database role, not a stale JWT claim', async () => {
  db.prepare("UPDATE users SET role = 'khach' WHERE id = ?").run(adminId);
  const demoted = await request('/products?all=1&limit=100', { headers: adminHeaders });
  assert.equal(demoted.status, 200);

  const forbidden = await request(`/products/${productId}/stock-logs`, { headers: adminHeaders });
  assert.equal(forbidden.status, 403);

  db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(adminId);
  const restored = await request(`/products/${productId}/stock-logs`, { headers: adminHeaders });
  assert.equal(restored.status, 200);
});

test('deleted accounts cannot continue using previously issued JWTs', async () => {
  const temporaryId = Number(db.prepare(
    "INSERT INTO users (name, email, password_hash, role) VALUES ('Temporary', 'temporary@test.invalid', 'unused', 'khach')"
  ).run().lastInsertRowid);
  const temporaryToken = sign({ id: temporaryId, role: 'admin' });
  db.prepare('DELETE FROM users WHERE id = ?').run(temporaryId);

  const response = await request('/orders/mine', {
    headers: { Authorization: `Bearer ${temporaryToken}` },
  });
  assert.equal(response.status, 401);
});

test('checkout rejects a product price changed since it was added to the cart', async () => {
  const response = await request('/orders', {
    method: 'POST',
    body: {
      ...customer,
      items: [{ product_id: productId, qty: 1, expected_unit_price: 100 }],
    },
    headers: {
      'Idempotency-Key': 'integration-price-change-key-0001',
      'X-Guest-Id': 'guest-identity-123456',
    },
  });
  assert.equal(response.status, 409);
  assert.match(response.data.error, /giá sản phẩm đã thay đổi/i);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(productId).stock, 5);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1);
});
test('cancelling an order restores stock once and records the admin', async () => {
  const cancelled = await request('/orders/1/status', {
    method: 'PATCH', body: { status: 'huy' }, headers: adminHeaders,
  });
  assert.equal(cancelled.status, 200);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(productId).stock, 7);
  const repeated = await request('/orders/1/status', {
    method: 'PATCH', body: { status: 'huy' }, headers: adminHeaders,
  });
  assert.equal(repeated.status, 400);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(productId).stock, 7);
  const cancelLog = db.prepare("SELECT * FROM stock_logs WHERE reason = 'huy_don'").get();
  assert.equal(cancelLog.changed_by, adminId);
  assert.equal(cancelLog.stock_before, 5);
  assert.equal(cancelLog.stock_after, 7);
});

test('simultaneous requests with the same key create one order', async () => {
  const payload = { ...customer, items: [{ product_id: productId, qty: 1 }] };
  const headers = { 'Idempotency-Key': 'integration-concurrent-key-0001', 'X-Guest-Id': 'guest-identity-123456' };
  const [a, b] = await Promise.all([
    request('/orders', { method: 'POST', body: payload, headers }),
    request('/orders', { method: 'POST', body: payload, headers }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 201]);
  assert.equal(a.data.id, b.data.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 2);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(productId).stock, 6);
});

test('empty or malformed order bodies return a client error instead of 500', async () => {
  const response = await request('/orders', {
    method: 'POST',
    headers: guestHeaders,
  });
  assert.equal(response.status, 400);
});

test('order total overflow is rejected and stock deduction is rolled back', async () => {
  const expensiveId = Number(db.prepare(
    "INSERT INTO products (name, slug, price, stock, is_active) VALUES ('Expensive', 'expensive-safe-limit', ?, 2, 1)"
  ).run(Number.MAX_SAFE_INTEGER).lastInsertRowid);
  const response = await request('/orders', {
    method: 'POST',
    body: { ...customer, items: [{ product_id: expensiveId, qty: 2 }] },
    headers: {
      'Idempotency-Key': 'integration-overflow-key-0001',
      'X-Guest-Id': 'guest-identity-123456',
    },
  });
  assert.equal(response.status, 400);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(expensiveId).stock, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 2);
});

test('product API rejects prices and stock outside the safe integer range', async () => {
  const response = await request('/products', {
    method: 'POST',
    headers: adminHeaders,
    body: {
      name: 'Unsafe product',
      price: Number.MAX_SAFE_INTEGER + 1,
      stock: 1,
      ocop_stars: 0,
    },
  });
  assert.equal(response.status, 400);
});

test('product API returns 400 for malformed field types instead of crashing', async () => {
  const invalidPayloads = [
    { name: { unexpected: true }, price: 100, stock: 1, ocop_stars: 0 },
    { name: 'Bad description', price: 100, stock: 1, description: { unexpected: true } },
    { name: 'Bad active', price: 100, stock: 1, is_active: 'sometimes' },
  ];

  for (const body of invalidPayloads) {
    const response = await request('/products', {
      method: 'POST',
      headers: adminHeaders,
      body,
    });
    assert.equal(response.status, 400);
  }
});

test.after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});
