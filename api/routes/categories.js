const router = require('express').Router();
const db = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { slugify, httpError } = require('../utils');

const parseParentId = (value) => {
  if (value == null || value === '') return null;
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw httpError(400, 'Danh mục cha không hợp lệ');
  return id;
};

const validateCategory = (name, parentId, currentId = null) => {
  if (typeof name !== 'string' || !name.trim()) throw httpError(400, 'Thiếu tên danh mục');
  if (name.trim().length > 120) throw httpError(400, 'Tên danh mục tối đa 120 ký tự');
  if (currentId != null && parentId === currentId) throw httpError(400, 'Danh mục không thể là cha của chính nó');
  if (parentId != null) {
    if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(parentId)) throw httpError(400, 'Danh mục cha không tồn tại');
    if (currentId != null) {
      const cycle = db.prepare('WITH RECURSIVE descendants(id) AS (SELECT id FROM categories WHERE parent_id = ? UNION ALL SELECT c.id FROM categories c JOIN descendants d ON c.parent_id = d.id) SELECT 1 FROM descendants WHERE id = ? LIMIT 1').get(currentId, parentId);
      if (cycle) throw httpError(409, 'Không thể chuyển danh mục vào một nhánh con của chính nó');
    }
  }
};

const toClientError = (error) => {
  if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return httpError(409, 'Tên hoặc đường dẫn danh mục đã tồn tại');
  if (String(error.message).includes('category hierarchy cycle')) return httpError(409, 'Thao tác tạo vòng lặp danh mục không được phép');
  if (String(error.message).includes('FOREIGN KEY constraint failed')) return httpError(400, 'Danh mục cha không hợp lệ');
  return error;
};

router.get('/', (_req, res) => {
  res.json(db.prepare('SELECT c.*, COUNT(p.id) AS product_count FROM categories c LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1 GROUP BY c.id ORDER BY c.name').all());
});

router.post('/', requireAdmin, (req, res, next) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const parentId = parseParentId(req.body?.parent_id);
    validateCategory(name, parentId);
    const info = db.prepare('INSERT INTO categories (name, slug, parent_id) VALUES (?, ?, ?)').run(name, slugify(name), parentId);
    res.status(201).json(db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid));
  } catch (error) { next(toClientError(error)); }
});

router.put('/:id', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw httpError(400, 'ID danh mục không hợp lệ');
    if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(id)) throw httpError(404, 'Không tìm thấy danh mục');
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const parentId = parseParentId(req.body?.parent_id);
    validateCategory(name, parentId, id);
    db.prepare('UPDATE categories SET name = ?, slug = ?, parent_id = ? WHERE id = ?').run(name, slugify(name), parentId, id);
    res.json(db.prepare('SELECT * FROM categories WHERE id = ?').get(id));
  } catch (error) { next(toClientError(error)); }
});

router.delete('/:id', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) throw httpError(400, 'ID danh mục không hợp lệ');
    const info = db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    if (!info.changes) throw httpError(404, 'Không tìm thấy danh mục');
    res.status(204).end();
  } catch (error) { next(toClientError(error)); }
});

module.exports = router;