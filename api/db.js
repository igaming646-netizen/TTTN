const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(process.env.DB_PATH || path.join(__dirname, 'store.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const migrate = db.transaction(() => {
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
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_order_items_order_product ON order_items(order_id, product_id);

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
CREATE INDEX IF NOT EXISTS idx_stock_logs_product_created ON stock_logs(product_id, created_at DESC);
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


/*
 * SQLite INTEGER affinity không tự từ chối số thực hoặc chuỗi số.
 * Các trigger dưới đây áp dụng cả với database đã tồn tại, không cần rebuild bảng.
 */
db.exec(`
CREATE TRIGGER IF NOT EXISTS validate_products_insert
BEFORE INSERT ON products BEGIN
  SELECT CASE WHEN typeof(NEW.price) != 'integer' OR NEW.price < 0
    THEN RAISE(ABORT, 'products.price must be a non-negative integer') END;
  SELECT CASE WHEN NEW.sale_price IS NOT NULL AND
      (typeof(NEW.sale_price) != 'integer' OR NEW.sale_price < 0 OR NEW.sale_price > NEW.price)
    THEN RAISE(ABORT, 'products.sale_price is invalid') END;
  SELECT CASE WHEN typeof(NEW.stock) != 'integer' OR NEW.stock < 0
    THEN RAISE(ABORT, 'products.stock must be a non-negative integer') END;
  SELECT CASE WHEN typeof(NEW.is_active) != 'integer' OR NEW.is_active NOT IN (0, 1)
    THEN RAISE(ABORT, 'products.is_active must be 0 or 1') END;
  SELECT CASE WHEN typeof(NEW.ocop_stars) != 'integer' OR NEW.ocop_stars NOT BETWEEN 0 AND 5
    THEN RAISE(ABORT, 'products.ocop_stars must be an integer from 0 to 5') END;
END;

CREATE TRIGGER IF NOT EXISTS validate_products_update
BEFORE UPDATE OF price, sale_price, stock, is_active, ocop_stars ON products BEGIN
  SELECT CASE WHEN typeof(NEW.price) != 'integer' OR NEW.price < 0
    THEN RAISE(ABORT, 'products.price must be a non-negative integer') END;
  SELECT CASE WHEN NEW.sale_price IS NOT NULL AND
      (typeof(NEW.sale_price) != 'integer' OR NEW.sale_price < 0 OR NEW.sale_price > NEW.price)
    THEN RAISE(ABORT, 'products.sale_price is invalid') END;
  SELECT CASE WHEN typeof(NEW.stock) != 'integer' OR NEW.stock < 0
    THEN RAISE(ABORT, 'products.stock must be a non-negative integer') END;
  SELECT CASE WHEN typeof(NEW.is_active) != 'integer' OR NEW.is_active NOT IN (0, 1)
    THEN RAISE(ABORT, 'products.is_active must be 0 or 1') END;
  SELECT CASE WHEN typeof(NEW.ocop_stars) != 'integer' OR NEW.ocop_stars NOT BETWEEN 0 AND 5
    THEN RAISE(ABORT, 'products.ocop_stars must be an integer from 0 to 5') END;
END;

CREATE TRIGGER IF NOT EXISTS validate_orders_insert
BEFORE INSERT ON orders BEGIN
  SELECT CASE WHEN typeof(NEW.total) != 'integer' OR NEW.total < 0
    THEN RAISE(ABORT, 'orders.total must be a non-negative integer') END;
END;
CREATE TRIGGER IF NOT EXISTS validate_orders_update
BEFORE UPDATE OF total ON orders BEGIN
  SELECT CASE WHEN typeof(NEW.total) != 'integer' OR NEW.total < 0
    THEN RAISE(ABORT, 'orders.total must be a non-negative integer') END;
END;

CREATE TRIGGER IF NOT EXISTS validate_order_items_insert
BEFORE INSERT ON order_items BEGIN
  SELECT CASE WHEN typeof(NEW.qty) != 'integer' OR NEW.qty NOT BETWEEN 1 AND 999
    THEN RAISE(ABORT, 'order_items.qty must be an integer from 1 to 999') END;
  SELECT CASE WHEN typeof(NEW.unit_price) != 'integer' OR NEW.unit_price < 0
    THEN RAISE(ABORT, 'order_items.unit_price must be a non-negative integer') END;
END;
CREATE TRIGGER IF NOT EXISTS validate_order_items_update
BEFORE UPDATE OF qty, unit_price ON order_items BEGIN
  SELECT CASE WHEN typeof(NEW.qty) != 'integer' OR NEW.qty NOT BETWEEN 1 AND 999
    THEN RAISE(ABORT, 'order_items.qty must be an integer from 1 to 999') END;
  SELECT CASE WHEN typeof(NEW.unit_price) != 'integer' OR NEW.unit_price < 0
    THEN RAISE(ABORT, 'order_items.unit_price must be a non-negative integer') END;
END;

-- Giữ các giá trị tiền/tồn kho trong miền số nguyên an toàn của JavaScript.
CREATE TRIGGER IF NOT EXISTS validate_safe_integer_ranges_products_insert
BEFORE INSERT ON products BEGIN
  SELECT CASE WHEN NEW.price > 9007199254740991 OR NEW.stock > 9007199254740991
    THEN RAISE(ABORT, 'products price/stock exceeds safe integer range') END;
  SELECT CASE WHEN NEW.sale_price IS NOT NULL AND NEW.sale_price > 9007199254740991
    THEN RAISE(ABORT, 'products.sale_price exceeds safe integer range') END;
END;
CREATE TRIGGER IF NOT EXISTS validate_safe_integer_ranges_products_update
BEFORE UPDATE OF price, sale_price, stock ON products BEGIN
  SELECT CASE WHEN NEW.price > 9007199254740991 OR NEW.stock > 9007199254740991
    THEN RAISE(ABORT, 'products price/stock exceeds safe integer range') END;
  SELECT CASE WHEN NEW.sale_price IS NOT NULL AND NEW.sale_price > 9007199254740991
    THEN RAISE(ABORT, 'products.sale_price exceeds safe integer range') END;
END;
CREATE TRIGGER IF NOT EXISTS validate_safe_integer_ranges_orders_insert
BEFORE INSERT ON orders WHEN NEW.total > 9007199254740991 BEGIN
  SELECT RAISE(ABORT, 'orders.total exceeds safe integer range');
END;
CREATE TRIGGER IF NOT EXISTS validate_safe_integer_ranges_orders_update
BEFORE UPDATE OF total ON orders WHEN NEW.total > 9007199254740991 BEGIN
  SELECT RAISE(ABORT, 'orders.total exceeds safe integer range');
END;
CREATE TRIGGER IF NOT EXISTS validate_safe_integer_ranges_order_items_insert
BEFORE INSERT ON order_items WHEN NEW.unit_price > 9007199254740991 BEGIN
  SELECT RAISE(ABORT, 'order_items.unit_price exceeds safe integer range');
END;
CREATE TRIGGER IF NOT EXISTS validate_safe_integer_ranges_order_items_update
BEFORE UPDATE OF unit_price ON order_items WHEN NEW.unit_price > 9007199254740991 BEGIN
  SELECT RAISE(ABORT, 'order_items.unit_price exceeds safe integer range');
END;

CREATE TRIGGER IF NOT EXISTS prevent_category_cycle_insert
BEFORE INSERT ON categories WHEN NEW.parent_id IS NOT NULL BEGIN
  SELECT CASE WHEN NEW.parent_id = NEW.id
    THEN RAISE(ABORT, 'category cannot be its own parent') END;
  SELECT CASE WHEN EXISTS (
    WITH RECURSIVE descendants(id) AS (
      SELECT NEW.id
      UNION
      SELECT c.id FROM categories c JOIN descendants d ON c.parent_id = d.id
    )
    SELECT 1 FROM descendants WHERE id = NEW.parent_id
  ) THEN RAISE(ABORT, 'category hierarchy cycle detected') END;
END;
CREATE TRIGGER IF NOT EXISTS prevent_category_cycle_update
BEFORE UPDATE OF parent_id ON categories WHEN NEW.parent_id IS NOT NULL BEGIN
  SELECT CASE WHEN NEW.parent_id = NEW.id
    THEN RAISE(ABORT, 'category cannot be its own parent') END;
  SELECT CASE WHEN EXISTS (
    WITH RECURSIVE descendants(id) AS (
      SELECT NEW.id
      UNION
      SELECT c.id FROM categories c JOIN descendants d ON c.parent_id = d.id
    )
    SELECT 1 FROM descendants WHERE id = NEW.parent_id
  ) THEN RAISE(ABORT, 'category hierarchy cycle detected') END;
END;

CREATE TRIGGER IF NOT EXISTS validate_idempotency_insert
BEFORE INSERT ON idempotency_keys BEGIN
  SELECT CASE WHEN NEW.owner_key IS NULL OR length(NEW.owner_key) = 0
    THEN RAISE(ABORT, 'idempotency owner_key is required') END;
  SELECT CASE WHEN NEW.request_hash IS NULL OR length(NEW.request_hash) != 64
    THEN RAISE(ABORT, 'idempotency request_hash is invalid') END;
END;
CREATE TRIGGER IF NOT EXISTS validate_idempotency_update
BEFORE UPDATE OF owner_key, request_hash ON idempotency_keys BEGIN
  SELECT CASE WHEN NEW.owner_key IS NULL OR length(NEW.owner_key) = 0
    THEN RAISE(ABORT, 'idempotency owner_key is required') END;
  SELECT CASE WHEN NEW.request_hash IS NULL OR length(NEW.request_hash) != 64
    THEN RAISE(ABORT, 'idempotency request_hash is invalid') END;
END;
`);

});

// Schema creation, additive migrations and trigger installation are atomic.
migrate();

module.exports = db;
