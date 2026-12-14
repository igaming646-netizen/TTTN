const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const Database = require('better-sqlite3');

const API_DIR = path.resolve(__dirname, '..');
const SEED_SCRIPT = path.join(API_DIR, 'seed-guard.js');

test('seed refuses to erase an existing order and stock audit history', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-seed-guard-'));
  const dbPath = path.join(dir, 'test.db');
  const env = { ...process.env, DB_PATH: dbPath };

  const init = spawnSync(process.execPath, ['-e', "require('./db').close()"], {
    cwd: API_DIR, env, encoding: 'utf8',
  });
  assert.equal(init.status, 0, init.stderr);

  const db = new Database(dbPath);
  const productId = Number(db.prepare(
    "INSERT INTO products (name, slug, price, stock) VALUES ('Preserved item', 'preserved-item', 100, 4)"
  ).run().lastInsertRowid);
  const orderId = Number(db.prepare(
    "INSERT INTO orders (customer_name, phone, address, total) VALUES ('Buyer', '0901234567', 'Address', 100)"
  ).run().lastInsertRowid);
  db.prepare(
    "INSERT INTO order_items (order_id, product_id, name, qty, unit_price) VALUES (?, ?, 'Preserved item', 1, 100)"
  ).run(orderId, productId);
  db.prepare(
    "INSERT INTO stock_logs (product_id, change, reason, order_id, stock_before, stock_after) VALUES (?, -1, 'dat_hang', ?, 5, 4)"
  ).run(productId, orderId);
  db.prepare(
    "INSERT INTO idempotency_keys (key, order_id, owner_key, request_hash) VALUES ('seed-guard-test-key', ?, 'guest:test-guest-identity', ?)"
  ).run(orderId, 'a'.repeat(64));
  db.close();

  const result = spawnSync(process.execPath, [SEED_SCRIPT], {
    cwd: API_DIR, env, encoding: 'utf8',
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Seed bị từ chối/);

  const verify = new Database(dbPath, { readonly: true });
  try {
    assert.equal(verify.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1);
    assert.equal(verify.prepare('SELECT COUNT(*) AS n FROM order_items').get().n, 1);
    assert.equal(verify.prepare('SELECT COUNT(*) AS n FROM stock_logs').get().n, 1);
    assert.equal(verify.prepare('SELECT COUNT(*) AS n FROM idempotency_keys').get().n, 1);
    assert.equal(verify.prepare('SELECT stock FROM products WHERE id = ?').get(productId).stock, 4);
  } finally {
    verify.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
