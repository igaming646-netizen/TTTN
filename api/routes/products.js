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

// Không tin MIME do trình duyệt khai báo; xác minh chữ ký file sau khi upload.
const validateUploadedImage = (req, _res, next) => {
  if (!req.file) return next();

  let fd;
  try {
    const header = Buffer.alloc(12);
    fd = fs.openSync(req.file.path, 'r');
    const bytesRead = fs.readSync(fd, header, 0, header.length, 0);
    const bytes = header.subarray(0, bytesRead);
    const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isGif = bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6));
    const isWebp = bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';

    if (!isJpeg && !isPng && !isGif && !isWebp) {
      removeUploadedFile(req.file);
      req.file = undefined;
      return next(httpError(400, 'Nội dung tệp không phải ảnh JPG, PNG, WEBP hoặc GIF hợp lệ'));
    }
    next();
  } catch (error) {
    removeUploadedFile(req.file);
    req.file = undefined;
    next(httpError(400, 'Không thể xác minh tệp ảnh tải lên'));
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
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
    if ([true, 1, 'true', '1'].includes(b.is_active)) b.is_active = true;
    else if ([false, 0, 'false', '0'].includes(b.is_active)) b.is_active = false;
    else b.is_active = 'invalid';
  }

  return b;
};

router.get('/', optionalAuth, (req, res) => {
  const { q, category, sort = 'newest' } = req.query;
  const showAll = req.query.all && req.user?.role === 'admin';
  const onlyOcop = req.query.ocop === '1';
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
  if (onlyOcop) where.push('p.ocop_stars BETWEEN 1 AND 5');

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
  if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 180 ||
      !Number.isSafeInteger(b.price) || b.price < 0)
    return 'Tên phải là chuỗi tối đa 180 ký tự và giá phải là số nguyên không âm trong giới hạn an toàn';

  const textLimits = {
    description: 10000,
    unit: 40,
    image: 2048,
    brand: 180,
    origin: 180,
    producer: 180,
    story: 10000,
  };
  for (const [field, maxLength] of Object.entries(textLimits)) {
    if (b[field] != null && (typeof b[field] !== 'string' || b[field].length > maxLength)) {
      return `Trường ${field} phải là văn bản tối đa ${maxLength} ký tự`;
    }
  }
  if (b.is_active !== undefined && typeof b.is_active !== 'boolean') {
    return 'Trạng thái hiển thị không hợp lệ';
  }
  if (b.sale_price != null &&
      (!Number.isSafeInteger(b.sale_price) || b.sale_price < 0 || b.sale_price > b.price))
    return 'Giá khuyến mãi không hợp lệ';
  if (!Number.isSafeInteger(b.stock) || b.stock < 0)
    return 'Tồn kho không hợp lệ';
  if (!Number.isSafeInteger(b.ocop_stars) || b.ocop_stars < 0 || b.ocop_stars > 5)
    return 'Số sao OCOP phải từ 0 đến 5';
  if (b.category_id != null && (!Number.isSafeInteger(b.category_id) || b.category_id < 1))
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

router.post('/', requireAdmin, upload.single('image'), validateUploadedImage, (req, res, next) => {
  const b = normalize(req.body || {});
  if (req.file) b.image = `/uploads/products/${req.file.filename}`;
  const err = validate(b);
  if (err) {
    removeUploadedFile(req.file);
    return next(httpError(400, err));
  }

  try {
    const name = b.name.trim();
    const createProduct = db.transaction(() => {
      const info = db.prepare(`INSERT INTO products (
        category_id, name, slug, description, price, sale_price, unit, stock,
        image, brand, origin, producer, ocop_stars, story
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        b.category_id, name, uniqueSlug(name), b.description ?? '', b.price,
        b.sale_price, b.unit ?? 'cái', b.stock, b.image ?? '', b.brand ?? '',
        b.origin ?? '', b.producer ?? '', b.ocop_stars, b.story ?? ''
      );
      if (b.stock > 0) {
        db.prepare(`INSERT INTO stock_logs
          (product_id, change, reason, changed_by, stock_before, stock_after)
          VALUES (?, ?, ?, ?, ?, ?)`).run(info.lastInsertRowid, b.stock, 'ton_kho_ban_dau', req.user.id, 0, b.stock);
      }
      return info.lastInsertRowid;
    });
    const productId = createProduct();
    res.status(201).json(db.prepare('SELECT * FROM products WHERE id = ?').get(productId));
  } catch (error) {
    removeUploadedFile(req.file);
    next(error);
  }
});

router.put('/:id', requireAdmin, upload.single('image'), validateUploadedImage, (req, res, next) => {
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
      unit=?, image=?, brand=?, origin=?, producer=?, ocop_stars=?,
      story=?, is_active=? WHERE id=?`)
      .run(
        b.category_id, b.name.trim(),
        b.name.trim() !== cur.name ? uniqueSlug(b.name.trim(), cur.id) : cur.slug,
        b.description, b.price, b.sale_price, b.unit, b.image,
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

// Điều chỉnh tồn kho riêng biệt, tránh ghi đè khi cập nhật thông tin sản phẩm.
const adjustStock = db.transaction((productId, delta, reason, changedBy) => {
  const product = db.prepare('SELECT id, stock FROM products WHERE id = ?').get(productId);
  if (!product) throw httpError(404, 'Không tìm thấy sản phẩm');
  const stockAfter = product.stock + delta;
  if (!Number.isSafeInteger(stockAfter) || stockAfter < 0) throw httpError(409, `Không thể điều chỉnh kho: tồn hiện tại là ${product.stock}`);
  db.prepare('UPDATE products SET stock = ? WHERE id = ?').run(stockAfter, product.id);
  db.prepare(`INSERT INTO stock_logs (product_id, change, reason, changed_by, stock_before, stock_after) VALUES (?, ?, ?, ?, ?, ?)`).run(product.id, delta, reason, changedBy, product.stock, stockAfter);
  return db.prepare('SELECT id, name, stock FROM products WHERE id = ?').get(product.id);
});

router.patch('/:id/stock', requireAdmin, (req, res, next) => {
  const delta = Number(req.body?.delta);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!Number.isSafeInteger(delta) || delta === 0) return next(httpError(400, 'Số lượng điều chỉnh phải là số nguyên khác 0'));
  if (!reason || reason.length > 250) return next(httpError(400, 'Lý do điều chỉnh là bắt buộc và tối đa 250 ký tự'));
  try { res.json(adjustStock(req.params.id, delta, reason, req.user.id)); }
  catch (error) { next(error); }
});

router.get('/:id/stock-logs', requireAdmin, (req, res, next) => {
  const product = db.prepare('SELECT id FROM products WHERE id = ?').get(req.params.id);
  if (!product) return next(httpError(404, 'Không tìm thấy sản phẩm'));
  const logs = db.prepare(`SELECT l.*, u.name AS changed_by_name FROM stock_logs l LEFT JOIN users u ON u.id = l.changed_by WHERE l.product_id = ? ORDER BY l.id DESC LIMIT 200`).all(product.id);
  res.json(logs);
});
// Xóa hẳn nếu sản phẩm chưa từng xuất hiện trong đơn hàng; nếu đã có lịch sử thì chỉ ẩn.
router.delete('/:id', requireAdmin, (req, res, next) => {
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!p) return next(httpError(404, 'Không tìm thấy sản phẩm'));

  const usedInOrder = db.prepare('SELECT 1 FROM order_items WHERE product_id = ? LIMIT 1').get(p.id);
  const hasStockHistory = db.prepare('SELECT 1 FROM stock_logs WHERE product_id = ? LIMIT 1').get(p.id);
  if (usedInOrder || hasStockHistory) {
    db.prepare('UPDATE products SET is_active = 0 WHERE id = ?').run(p.id);
    return res.json({
      deleted: false,
      hidden: true,
      message: 'Sản phẩm đã có lịch sử đơn hàng hoặc biến động kho nên không thể xóa hẳn — đã chuyển sang "Đã ẩn" để giữ nguyên lịch sử.',
    });
  }

  db.prepare('DELETE FROM products WHERE id = ?').run(p.id);
  removeLocalImage(p.image);
  res.status(204).end();
});

module.exports = router;
