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
`);

// Migration CSDL cũ (mục 2.4 báo cáo): thêm 4 cột OCOP nếu CSDL đã tồn tại
// trước khi thiết kế này được áp dụng. Không đổi tên/xóa cột cũ, không đổi
// cấu trúc các bảng khác.
const cols = db.prepare('PRAGMA table_info(products)').all().map((c) => c.name);
if (!cols.includes('origin')) db.exec("ALTER TABLE products ADD COLUMN origin TEXT DEFAULT ''");
if (!cols.includes('producer')) db.exec("ALTER TABLE products ADD COLUMN producer TEXT DEFAULT ''");
if (!cols.includes('ocop_stars'))
  db.exec('ALTER TABLE products ADD COLUMN ocop_stars INTEGER DEFAULT 0 CHECK (ocop_stars BETWEEN 0 AND 5)');
if (!cols.includes('story')) db.exec("ALTER TABLE products ADD COLUMN story TEXT DEFAULT ''");

module.exports = db;
