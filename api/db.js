const Database = require('better-sqlite3');
const path = require('path');
const db = new Database(path.join(__dirname, 'store.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, description TEXT DEFAULT '',
  price INTEGER NOT NULL CHECK (price >= 0),
  sale_price INTEGER CHECK (sale_price IS NULL OR sale_price >= 0),
  unit TEXT DEFAULT 'cái', stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  image TEXT DEFAULT '', brand TEXT DEFAULT '', is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), origin TEXT DEFAULT '',
  producer TEXT DEFAULT '', ocop_stars INTEGER DEFAULT 0 CHECK (ocop_stars BETWEEN 0 AND 5), story TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'khach' CHECK (role IN ('khach','admin'))
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'moi' CHECK (status IN ('moi','dang_giao','hoan_thanh','huy')),
  total INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL, name TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0), unit_price INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')), owner_key TEXT, request_hash TEXT
);
CREATE TABLE IF NOT EXISTS stock_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id),
  change INTEGER NOT NULL, reason TEXT NOT NULL, order_id INTEGER REFERENCES orders(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Migrations for installations created by earlier versions.
const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
const productCols = columns('products');
if (!productCols.includes('origin')) db.exec("ALTER TABLE products ADD COLUMN origin TEXT DEFAULT ''");
if (!productCols.includes('producer')) db.exec("ALTER TABLE products ADD COLUMN producer TEXT DEFAULT ''");
if (!productCols.includes('ocop_stars')) db.exec('ALTER TABLE products ADD COLUMN ocop_stars INTEGER DEFAULT 0');
if (!productCols.includes('story')) db.exec("ALTER TABLE products ADD COLUMN story TEXT DEFAULT ''");
const idemCols = columns('idempotency_keys');
if (!idemCols.includes('owner_key')) db.exec('ALTER TABLE idempotency_keys ADD COLUMN owner_key TEXT');
if (!idemCols.includes('request_hash')) db.exec('ALTER TABLE idempotency_keys ADD COLUMN request_hash TEXT');

// Triggers enforce integer/domain constraints even on databases created before these checks existed.
db.exec(`
CREATE TRIGGER IF NOT EXISTS products_validate_insert BEFORE INSERT ON products BEGIN
  SELECT CASE WHEN typeof(NEW.price)!='integer' OR NEW.price<0 THEN RAISE(ABORT,'invalid product price') END;
  SELECT CASE WHEN NEW.sale_price IS NOT NULL AND (typeof(NEW.sale_price)!='integer' OR NEW.sale_price<0 OR NEW.sale_price>NEW.price) THEN RAISE(ABORT,'invalid sale price') END;
  SELECT CASE WHEN typeof(NEW.stock)!='integer' OR NEW.stock<0 THEN RAISE(ABORT,'invalid product stock') END;
  SELECT CASE WHEN typeof(NEW.is_active)!='integer' OR NEW.is_active NOT IN (0,1) THEN RAISE(ABORT,'invalid active flag') END;
  SELECT CASE WHEN typeof(NEW.ocop_stars)!='integer' OR NEW.ocop_stars NOT IN (0,3,4,5) THEN RAISE(ABORT,'invalid OCOP stars') END;
END;
CREATE TRIGGER IF NOT EXISTS products_validate_update BEFORE UPDATE ON products BEGIN
  SELECT CASE WHEN typeof(NEW.price)!='integer' OR NEW.price<0 THEN RAISE(ABORT,'invalid product price') END;
  SELECT CASE WHEN NEW.sale_price IS NOT NULL AND (typeof(NEW.sale_price)!='integer' OR NEW.sale_price<0 OR NEW.sale_price>NEW.price) THEN RAISE(ABORT,'invalid sale price') END;
  SELECT CASE WHEN typeof(NEW.stock)!='integer' OR NEW.stock<0 THEN RAISE(ABORT,'invalid product stock') END;
  SELECT CASE WHEN typeof(NEW.is_active)!='integer' OR NEW.is_active NOT IN (0,1) THEN RAISE(ABORT,'invalid active flag') END;
  SELECT CASE WHEN typeof(NEW.ocop_stars)!='integer' OR NEW.ocop_stars NOT IN (0,3,4,5) THEN RAISE(ABORT,'invalid OCOP stars') END;
END;
CREATE TRIGGER IF NOT EXISTS order_items_validate_insert BEFORE INSERT ON order_items BEGIN
  SELECT CASE WHEN typeof(NEW.qty)!='integer' OR NEW.qty<1 OR NEW.qty>999 THEN RAISE(ABORT,'invalid order quantity') END;
  SELECT CASE WHEN typeof(NEW.unit_price)!='integer' OR NEW.unit_price<0 THEN RAISE(ABORT,'invalid order item price') END;
END;
CREATE TRIGGER IF NOT EXISTS order_items_validate_update BEFORE UPDATE OF qty, unit_price ON order_items BEGIN
  SELECT CASE WHEN typeof(NEW.qty)!='integer' OR NEW.qty<1 OR NEW.qty>999 THEN RAISE(ABORT,'invalid order quantity') END;
  SELECT CASE WHEN typeof(NEW.unit_price)!='integer' OR NEW.unit_price<0 THEN RAISE(ABORT,'invalid order item price') END;
END;
CREATE TRIGGER IF NOT EXISTS orders_validate_insert BEFORE INSERT ON orders BEGIN
  SELECT CASE WHEN typeof(NEW.total)!='integer' OR NEW.total<0 THEN RAISE(ABORT,'invalid order total') END;
END;
CREATE TRIGGER IF NOT EXISTS orders_validate_update BEFORE UPDATE OF total ON orders BEGIN
  SELECT CASE WHEN typeof(NEW.total)!='integer' OR NEW.total<0 THEN RAISE(ABORT,'invalid order total') END;
END;
CREATE TRIGGER IF NOT EXISTS categories_prevent_cycle_insert BEFORE INSERT ON categories WHEN NEW.parent_id IS NOT NULL BEGIN
  SELECT CASE WHEN NEW.parent_id=NEW.id THEN RAISE(ABORT,'category cycle') END;
END;
CREATE TRIGGER IF NOT EXISTS categories_prevent_cycle_update BEFORE UPDATE OF parent_id ON categories WHEN NEW.parent_id IS NOT NULL BEGIN
  SELECT CASE WHEN NEW.parent_id=NEW.id OR EXISTS (
    WITH RECURSIVE descendants(id) AS (
      SELECT id FROM categories WHERE parent_id=NEW.id
      UNION ALL SELECT c.id FROM categories c JOIN descendants d ON c.parent_id=d.id
    ) SELECT 1 FROM descendants WHERE id=NEW.parent_id
  ) THEN RAISE(ABORT,'category cycle') END;
END;
`);
module.exports = db;
