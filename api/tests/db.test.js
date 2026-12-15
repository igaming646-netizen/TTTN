const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-store-db-test-'));
process.env.DB_PATH = path.join(tempDir, 'test.db');
const db = require('../db');

test('schema initializes and stock log index exists', () => {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((x) => x.name);
  assert.ok(tables.includes('stock_logs'));
  const index = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'idx_stock_logs_product_created'").get();
  assert.ok(index);
});

test('product triggers reject fractional stock, invalid OCOP stars and invalid active state', () => {
  assert.throws(() => db.prepare("INSERT INTO products (name, slug, price, stock) VALUES ('Fractional', 'fractional-stock', 100, 1.5)").run(), /products.stock must be a non-negative integer/);
  assert.throws(() => db.prepare("INSERT INTO products (name, slug, price, stock, ocop_stars) VALUES ('Fractional star', 'fractional-star', 100, 1, 3.5)").run(), /products.ocop_stars must be an integer/);
  assert.throws(() => db.prepare("INSERT INTO products (name, slug, price, stock, is_active) VALUES ('Bad active', 'bad-active', 100, 1, 2)").run(), /products.is_active must be 0 or 1/);
  assert.throws(() => db.prepare("INSERT INTO products (name, slug, price, stock, sale_price) VALUES ('Bad sale', 'bad-sale', 100, 1, 150)").run());
});

test('category triggers reject self-parenting and hierarchy cycles', () => {
  const insert = db.prepare('INSERT INTO categories (name, slug, parent_id) VALUES (?, ?, ?)');
  const a = Number(insert.run('Parent', 'parent', null).lastInsertRowid);
  const b = Number(insert.run('Child', 'child', a).lastInsertRowid);
  assert.throws(() => db.prepare('UPDATE categories SET parent_id = ? WHERE id = ?').run(b, a), /category hierarchy cycle detected/);
  assert.throws(() => db.prepare('UPDATE categories SET parent_id = id WHERE id = ?').run(a), /category cannot be its own parent/);
});

test('order and order item triggers reject invalid monetary and quantity values', () => {
  assert.throws(() => db.prepare("INSERT INTO orders (customer_name, phone, address, total) VALUES ('Test', '0900000000', 'Test address', -1)").run(), /orders.total must be a non-negative integer/);
  const orderId = db.prepare("INSERT INTO orders (customer_name, phone, address, total) VALUES ('Test', '0900000000', 'Test address', 0)").run().lastInsertRowid;
  assert.throws(() => db.prepare("INSERT INTO order_items (order_id, name, qty, unit_price) VALUES (?, 'Item', 1000, 100)").run(orderId), /order_items.qty must be an integer from 1 to 999/);
  assert.throws(() => db.prepare("INSERT INTO order_items (order_id, name, qty, unit_price) VALUES (?, 'Item', 1, 1.5)").run(orderId), /order_items.unit_price must be a non-negative integer/);
});

test('database triggers reject monetary and stock values beyond JavaScript safe integers', () => {
  const unsafe = Number.MAX_SAFE_INTEGER + 1;
  assert.throws(() => db.prepare(
    "INSERT INTO products (name, slug, price, stock) VALUES ('Unsafe price', 'unsafe-price', ?, 1)"
  ).run(unsafe), /safe integer range/);
  assert.throws(() => db.prepare(
    "INSERT INTO products (name, slug, price, stock) VALUES ('Unsafe stock', 'unsafe-stock', 1, ?)"
  ).run(unsafe), /safe integer range/);
});

test('idempotency rows require a valid SHA-256 request hash', () => {
  const orderId = db.prepare("INSERT INTO orders (customer_name, phone, address, total) VALUES ('Test', '0900000000', 'Test address', 0)").run().lastInsertRowid;
  assert.throws(() => db.prepare('INSERT INTO idempotency_keys (key, order_id, owner_key, request_hash) VALUES (?, ?, ?, ?)').run('bad-hash-key-0001', orderId, 'guest:test-guest-id-123456', 'invalid'), /idempotency request_hash is invalid/);
});

test.after(() => {
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});
