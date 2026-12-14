const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const Database = require('better-sqlite3');

test('legacy database migration preserves data and adds missing columns', (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-legacy-migration-'));
  const dbPath = path.join(tempDir, 'legacy.db');
  const legacy = new Database(dbPath);

  try {
    legacy.pragma('foreign_keys = ON');
    legacy.exec(`
      CREATE TABLE categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL
      );
      CREATE TABLE products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        description TEXT DEFAULT '',
        price INTEGER NOT NULL,
        sale_price INTEGER,
        unit TEXT DEFAULT 'cái',
        stock INTEGER NOT NULL DEFAULT 0,
        image TEXT DEFAULT '',
        brand TEXT DEFAULT '',
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'khach'
      );
      CREATE TABLE orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        customer_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        address TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'moi',
        total INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE order_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        qty INTEGER NOT NULL,
        unit_price INTEGER NOT NULL
      );
      CREATE TABLE idempotency_keys (
        key TEXT PRIMARY KEY,
        order_id INTEGER NOT NULL REFERENCES orders(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE stock_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL REFERENCES products(id),
        change INTEGER NOT NULL,
        reason TEXT NOT NULL,
        order_id INTEGER REFERENCES orders(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      INSERT INTO categories (id, name, slug) VALUES (1, 'Đặc sản', 'dac-san');
      INSERT INTO products (id, category_id, name, slug, price, stock)
        VALUES (10, 1, 'Mật ong', 'mat-ong', 120000, 7);
      INSERT INTO orders (id, customer_name, phone, address, total)
        VALUES (20, 'Khách cũ', '0900000000', 'Địa chỉ cũ', 240000);
      INSERT INTO order_items (id, order_id, product_id, name, qty, unit_price)
        VALUES (30, 20, 10, 'Mật ong', 2, 120000);
      INSERT INTO idempotency_keys (key, order_id)
        VALUES ('legacy-order-key', 20);
      INSERT INTO stock_logs (id, product_id, change, reason, order_id)
        VALUES (40, 10, -2, 'Đặt hàng cũ', 20);
    `);
  } finally {
    legacy.close();
  }

  const migration = spawnSync(process.execPath, ['-e', "require('./db').close()"], {
    cwd: __dirname.replace(/[\\/]tests$/, ''),
    env: { ...process.env, DB_PATH: dbPath },
    encoding: 'utf8'
  });

  assert.equal(migration.status, 0, `Migration failed:\n${migration.stderr || migration.stdout}`);

  const migrated = new Database(dbPath, { readonly: true });
  try {
    const product = migrated.prepare('SELECT * FROM products WHERE id = 10').get();
    assert.equal(product.name, 'Mật ong');
    assert.equal(product.stock, 7);
    assert.equal(product.origin, '');
    assert.equal(product.producer, '');
    assert.equal(product.ocop_stars, 0);
    assert.equal(product.story, '');

    const order = migrated.prepare('SELECT * FROM orders WHERE id = 20').get();
    assert.equal(order.total, 240000);
    assert.equal(migrated.prepare('SELECT COUNT(*) AS count FROM order_items WHERE order_id = 20').get().count, 1);

    const key = migrated.prepare('SELECT * FROM idempotency_keys WHERE key = ?').get('legacy-order-key');
    assert.equal(key.order_id, 20);
    assert.equal(key.owner_key, null);
    assert.equal(key.request_hash, null);

    const log = migrated.prepare('SELECT * FROM stock_logs WHERE id = 40').get();
    assert.equal(log.change, -2);
    assert.equal(log.reason, 'Đặt hàng cũ');
    assert.equal(log.stock_before, null);
    assert.equal(log.stock_after, null);

    const trigger = migrated.prepare("SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = 'validate_idempotency_insert'").get();
    assert.ok(trigger, 'new integrity triggers should be installed');
  } finally {
    migrated.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});


test('actual repository database migration preserves all existing rows', (t) => {
  // This commit is the last revision that contains the project's tracked sample DB.
  const legacyCommit = '85a73882ecaa05eab2fc9ce6ca12ad6100f02eb1';
  const repoRoot = path.resolve(__dirname, '../..');
  const extracted = spawnSync('git', ['show', `${legacyCommit}:api/store.db`], {
    cwd: repoRoot,
    encoding: null,
    maxBuffer: 5 * 1024 * 1024
  });

  assert.equal(extracted.status, 0, `Could not extract historical database:\n${extracted.stderr?.toString() || ''}`);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-real-db-migration-'));
  const dbPath = path.join(tempDir, 'store.db');
  fs.writeFileSync(dbPath, extracted.stdout);

  const snapshot = (database) => {
    const tables = database.prepare(`
      SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
      ORDER BY name
    `).all().map((row) => row.name);

    return Object.fromEntries(tables.map((table) => {
      const columns = database.prepare(`PRAGMA table_info("${table}")`).all().map((column) => column.name);
      const projection = columns.map((column) => `"${column.replace(/"/g, '""')}"`).join(', ');
      return [table, {
        columns,
        rows: database.prepare(`SELECT ${projection} FROM "${table}" ORDER BY rowid`).all()
      }];
    }));
  };

  const beforeDb = new Database(dbPath, { readonly: true });
  let before;
  try {
    before = snapshot(beforeDb);
  } finally {
    beforeDb.close();
  }

  const migration = spawnSync(process.execPath, ['-e', "require('./db').close()"], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DB_PATH: dbPath },
    encoding: 'utf8'
  });

  assert.equal(migration.status, 0, `Migration of repository database failed:\n${migration.stderr || migration.stdout}`);

  const migrated = new Database(dbPath, { readonly: true });
  try {
    const after = snapshot(migrated);
    for (const [table, snapshot] of Object.entries(before)) {
      const projection = snapshot.columns.map((column) => `"${column.replace(/"/g, '""')}"`).join(', ');
      const rowsAfter = migrated.prepare(`SELECT ${projection} FROM "${table}" ORDER BY rowid`).all();
      assert.deepEqual(rowsAfter, snapshot.rows, `Existing values in ${table} must remain unchanged`);
    }
    assert.equal(migrated.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(migrated.pragma('foreign_key_check'), []);
  } finally {
    migrated.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
