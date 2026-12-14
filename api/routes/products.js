const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { requireAdmin, optionalAuth } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { slugify, httpError } = require('../utils');

const SORTS = {
  newest: 'p.id DESC',
  price_asc: 'COALESCE(p.sale_price, p.price) ASC',
  price_desc: 'COALESCE(p.sale_price, p.price) DESC',
  name: 'p.name ASC',
};

const uploadDir = path.resolve(__dirname, '..', 'uploads', 'products');

const removeUploadedFile = (file) => {
  if (file?.path) fs.promises.unlink(file.path).catch(() => {});
};

// Chỉ xóa file thuộc thư mục upload sản phẩm; không xóa URL bên ngoài.
const removeLocalImage = (image) => {
  if (typeof image !== 'string' || !image.startsWith('/uploads/products/')) return;
  const filePath = path.resolve(__dirname, '..', image.replace(/^\/+/, ''));
  if (filePath.startsWith(`${uploadDir}${path.sep}`)) {
    fs.promises.unlink(filePath).catch(() => {});
  }
};

// FormData truyền giá trị dạng chuỗi, vì vậy cần chuẩn hóa trước khi validate.
const normalize = (data) => {
  const b = { ...data };

  for (const key of ['price', 'stock', 'ocop_stars']) {
    b[key] = b[key] === '' || b[key] == null ? (key === 'price' ? NaN : 0) : Number(b[key]);
  }

  b.category_id = b.category_id === '' || b.category_id == null
    ? null
    : Number(b.category_id);

  b.sale_price = b.sale_price === '' || b.sale_price == null
    ? null
    : Number(b.sale_price);

  if (b.is_active !== undefined) {
    b.is_active = b.is_active === true || b.is_active === 1 || b.is_active === 'true' || b.is_active === '1';
  }

  return b;
};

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
    params.push(`%${q}%`, `%${q}%`, `%${slugify(q)}%`);
  }
  if (category) {
    where.push('c.slug = ?');
    params.push(category);
  }

  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = `FROM products p LEFT JOIN categories c ON c.id = p.category_id ${w}`;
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
  if (!b.name?.trim() || !Number.isInteger(b.price) || b.price < 0)
    return 'Tên hoặc giá không hợp lệ';
  if (b.sale_price != null &&
      (!Number.isInteger(b.sale_price) || b.sale_price < 0 || b.sale_price > b.price))
    return 'Giá khuyến mãi không hợp lệ';
  if (!Number.isInteger(b.stock) || b.stock < 0)
    return 'Tồn kho không hợp lệ';
  if (!Number.isInteger(b.ocop_stars) || b.ocop_stars < 0 || b.ocop_stars > 5)
    return 'Số sao OCOP phải từ 0 đến 5';
  if (b.category_id != null && (!Number.isInteger(b.category_id) || b.category_id < 1))
    return 'Danh mục không hợp lệ';
  return null;
};

const uniqueSlug = (name, excludeId = 0) => {
  const base = slugify(name);
  let slug = base;
  let i = 1;
  while (db.prepare('SELECT 1 FROM products WHERE slug = ? AND id != ?').get(slug, excludeId))
    slug = `${base}-${++i}`;
  return slug;
};

router.post('/', requireAdmin, upload.single('image'), (req, res, next) => {
  const b = normalize(req.body || {});
  if (req.file) b.image = `/uploads/products/${req.file.filename}`;
  const err = validate(b);
  if (err) {
    removeUploadedFile(req.file);
    return next(httpError(400, err));
  }

  try {
    const name = b.name.trim();
    const info = db
      .prepare(`INSERT INTO products (
        category_id, name, slug, description, price, sale_price, unit, stock,
        image, brand, origin, producer, ocop_stars, story
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(
        b.category_id, name, uniqueSlug(name), b.description ?? '', b.price,
        b.sale_price, b.unit ?? 'cái', b.stock, b.image ?? '', b.brand ?? '',
        b.origin ?? '', b.producer ?? '', b.ocop_stars, b.story ?? ''
      );

    res.status(201).json(db.prepare('SELECT * FROM products WHERE id = ?').get(info.lastInsertRowid));
  } catch (error) {
    removeUploadedFile(req.file);
    next(error);
  }
});

router.put('/:id', requireAdmin, upload.single('image'), (req, res, next) => {
  const cur = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!cur) {
    removeUploadedFile(req.file);
    return next(httpError(404, 'Không tìm thấy sản phẩm'));
  }

  const b = normalize({ ...cur, ...(req.body || {}) });
  if (req.file) b.image = `/uploads/products/${req.file.filename}`;
  const err = validate(b);
  if (err) {
    removeUploadedFile(req.file);
    return next(httpError(400, err));
  }

  try {
    db.prepare(`UPDATE products SET
      category_id=?, name=?, slug=?, description=?, price=?, sale_price=?,
      unit=?, stock=?, image=?, brand=?, origin=?, producer=?, ocop_stars=?,
      story=?, is_active=? WHERE id=?`)
      .run(
        b.category_id, b.name.trim(),
        b.name.trim() !== cur.name ? uniqueSlug(b.name.trim(), cur.id) : cur.slug,
        b.description, b.price, b.sale_price, b.unit, b.stock, b.image,
        b.brand, b.origin, b.producer, b.ocop_stars, b.story,
        b.is_active ? 1 : 0, cur.id
      );

    if (req.file && cur.image !== b.image) removeLocalImage(cur.image);
    res.json(db.prepare('SELECT * FROM products WHERE id = ?').get(cur.id));
  } catch (error) {
    removeUploadedFile(req.file);
    next(error);
  }
});

// Xóa hẳn nếu sản phẩm chưa từng xuất hiện trong đơn hàng; nếu đã có lịch sử thì chỉ ẩn.
router.delete('/:id', requireAdmin, (req, res, next) => {
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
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
  removeLocalImage(p.image);
  res.status(204).end();
});

module.exports = router;
