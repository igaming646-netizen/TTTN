const router = require('express').Router();
const db = require('../db');
const { requireAdmin, optionalAuth } = require('../middleware/auth');
const { slugify, httpError } = require('../utils');

const SORTS = {
  newest: 'p.id DESC',
  price_asc: 'COALESCE(p.sale_price, p.price) ASC',
  price_desc: 'COALESCE(p.sale_price, p.price) DESC',
  name: 'p.name ASC',
};

// GET /api/products?q=&category=slug&sort=&page=&limit=&all=1 (all: admin xem cả sp ẩn)
router.get('/', optionalAuth, (req, res) => {
  const { q, category, sort = 'newest' } = req.query;
  const showAll = req.query.all && req.user?.role === 'admin';
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 12));

  const where = [];
  const params = [];
  if (!showAll) where.push('p.is_active = 1');
  if (q) {
    where.push('(p.name LIKE ? OR p.brand LIKE ? OR p.slug LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${slugify(q)}%`); // slug cho phép tìm không dấu
  }
  if (category) {
    where.push('c.slug = ?');
    params.push(category);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = `FROM products p LEFT JOIN categories c ON c.id = p.category_id ${w}`;

  // p.* đã bao gồm origin, producer, ocop_stars, story (xem mục 2.4 báo cáo)
  const total = db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...params).n;
  const items = db
    .prepare(`SELECT p.*, c.name AS category_name ${from}
              ORDER BY ${SORTS[sort] || SORTS.newest} LIMIT ? OFFSET ?`)
    .all(...params, limit, (page - 1) * limit);

  res.json({ items, total, page, pages: Math.ceil(total / limit) });
});

router.get('/:idOrSlug', (req, res, next) => {
  const k = req.params.idOrSlug;
  const p = db
    .prepare(`SELECT p.*, c.name AS category_name FROM products p
              LEFT JOIN categories c ON c.id = p.category_id
              WHERE (p.id = ? OR p.slug = ?) AND p.is_active = 1`)
    .get(k, k);
  p ? res.json(p) : next(httpError(404, 'Không tìm thấy sản phẩm'));
});

const validate = (b) => {
  if (!b.name || !Number.isInteger(b.price) || b.price < 0) return 'Tên hoặc giá không hợp lệ';
  if (b.sale_price != null && (!Number.isInteger(b.sale_price) || b.sale_price > b.price))
    return 'Giá khuyến mãi không hợp lệ';
  if (b.stock != null && (!Number.isInteger(b.stock) || b.stock < 0)) return 'Tồn kho không hợp lệ';
  if (b.ocop_stars != null && (!Number.isInteger(b.ocop_stars) || b.ocop_stars < 0 || b.ocop_stars > 5))
    return 'Số sao OCOP phải từ 0 đến 5';
  return null;
};

const uniqueSlug = (name, excludeId = 0) => {
  const base = slugify(name);
  let slug = base, i = 1;
  while (db.prepare('SELECT 1 FROM products WHERE slug = ? AND id != ?').get(slug, excludeId))
    slug = `${base}-${++i}`;
  return slug;
};

router.post('/', requireAdmin, (req, res, next) => {
  const b = req.body;
  const err = validate(b);
  if (err) return next(httpError(400, err));
  const info = db
    .prepare(`INSERT INTO products (category_id, name, slug, description, price, sale_price, unit, stock,
              image, brand, origin, producer, ocop_stars, story)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(b.category_id ?? null, b.name, uniqueSlug(b.name), b.description ?? '', b.price,
         b.sale_price ?? null, b.unit ?? 'cái', b.stock ?? 0, b.image ?? '', b.brand ?? '',
         b.origin ?? '', b.producer ?? '', b.ocop_stars ?? 0, b.story ?? '');
  res.status(201).json(db.prepare('SELECT * FROM products WHERE id = ?').get(info.lastInsertRowid));
});

router.put('/:id', requireAdmin, (req, res, next) => {
  const cur = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!cur) return next(httpError(404, 'Không tìm thấy sản phẩm'));
  const b = { ...cur, ...req.body };
  const err = validate(b);
  if (err) return next(httpError(400, err));
  db.prepare(`UPDATE products SET category_id=?, name=?, slug=?, description=?, price=?, sale_price=?,
              unit=?, stock=?, image=?, brand=?, origin=?, producer=?, ocop_stars=?, story=?,
              is_active=? WHERE id=?`)
    .run(b.category_id, b.name, b.name !== cur.name ? uniqueSlug(b.name, cur.id) : cur.slug,
         b.description, b.price, b.sale_price, b.unit, b.stock, b.image, b.brand,
         b.origin, b.producer, b.ocop_stars, b.story, b.is_active ? 1 : 0, cur.id);
  res.json(db.prepare('SELECT * FROM products WHERE id = ?').get(cur.id));
});

// Xóa hẳn nếu sản phẩm chưa từng xuất hiện trong đơn hàng nào; nếu đã có
// lịch sử đơn hàng thì chỉ ẩn để không làm sai lệch dữ liệu đã bán.
router.delete('/:id', requireAdmin, (req, res, next) => {
  const p = db.prepare('SELECT id FROM products WHERE id = ?').get(req.params.id);
  if (!p) return next(httpError(404, 'Không tìm thấy sản phẩm'));

  const usedInOrder = db.prepare('SELECT 1 FROM order_items WHERE product_id = ? LIMIT 1').get(p.id);
  if (usedInOrder) {
    db.prepare('UPDATE products SET is_active = 0 WHERE id = ?').run(p.id);
    return res.json({
      deleted: false,
      hidden: true,
      message: 'Sản phẩm đã từng được đặt hàng nên không thể xóa hẳn — đã chuyển sang "Đã ẩn" để giữ nguyên lịch sử đơn hàng.',
    });
  }

  db.prepare('DELETE FROM products WHERE id = ?').run(p.id);
  res.status(204).end();
});

module.exports = router;
