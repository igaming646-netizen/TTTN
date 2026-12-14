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
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT '',
  price INTEGER NOT NULL CHECK (price >= 0),
  sale_price INTEGER CHECK (sale_price IS NULL OR sale_price >= 0),
  unit TEXT DEFAULT 'cái',
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  image TEXT DEFAULT '',
  brand TEXT DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  origin TEXT DEFAULT '',
  producer TEXT DEFAULT '',
  ocop_stars INTEGER DEFAULT 0 CHECK (ocop_stars BETWEEN 0 AND 5),
  story TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'khach' CHECK (role IN ('khach','admin'))
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'moi' CHECK (status IN ('moi','dang_giao','hoan_thanh','huy')),
  total INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);

-- Chống tạo đơn trùng: khóa gắn với chủ sở hữu và hash nội dung yêu cầu.
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  owner_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Nhật ký biến động kho.
CREATE TABLE IF NOT EXISTS stock_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  change INTEGER NOT NULL,
  reason TEXT NOT NULL,
  order_id INTEGER REFERENCES orders(id),
  changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  stock_before INTEGER,
  stock_after INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Bổ sung metadata cho nhật ký kho cũ mà không xóa lịch sử hiện có.
const stockLogCols = db.prepare('PRAGMA table_info(stock_logs)').all().map((col) => col.name);
if (!stockLogCols.includes('changed_by')) {
  db.exec('ALTER TABLE stock_logs ADD COLUMN changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL');
}
if (!stockLogCols.includes('stock_before')) {
  db.exec('ALTER TABLE stock_logs ADD COLUMN stock_before INTEGER');
}
if (!stockLogCols.includes('stock_after')) {
  db.exec('ALTER TABLE stock_logs ADD COLUMN stock_after INTEGER');
}

// Migration cộng thêm cột, không xóa hoặc thay đổi dữ liệu đơn hàng/khóa cũ.
const idempotencyCols = db.prepare('PRAGMA table_info(idempotency_keys)').all().map((col) => col.name);
if (!idempotencyCols.includes('owner_key')) {
  db.exec('ALTER TABLE idempotency_keys ADD COLUMN owner_key TEXT');
}
if (!idempotencyCols.includes('request_hash')) {
  db.exec('ALTER TABLE idempotency_keys ADD COLUMN request_hash TEXT');
}

const cols = db.prepare('PRAGMA table_info(products)').all().map((col) => col.name);
if (!cols.includes('origin')) db.exec("ALTER TABLE products ADD COLUMN origin TEXT DEFAULT ''");
if (!cols.includes('producer')) db.exec("ALTER TABLE products ADD COLUMN producer TEXT DEFAULT ''");
if (!cols.includes('ocop_stars'))
  db.exec('ALTER TABLE products ADD COLUMN ocop_stars INTEGER DEFAULT 0 CHECK (ocop_stars BETWEEN 0 AND 5)');
if (!cols.includes('story')) db.exec("ALTER TABLE products ADD COLUMN story TEXT DEFAULT ''");

module.exports = db;
