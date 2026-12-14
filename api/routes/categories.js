const router = require('express').Router();
const db = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { slugify, httpError } = require('../utils');

router.get('/', (_req, res) => {
  res.json(
    db.prepare(`
      SELECT c.*, COUNT(p.id) AS product_count
      FROM categories c LEFT JOIN products p ON p.category_id = c.id AND p.is_active = 1
      GROUP BY c.id ORDER BY c.name`).all()
  );
});

router.post('/', requireAdmin, (req, res, next) => {
  const { name, parent_id = null } = req.body;
  if (!name) return next(httpError(400, 'Thiếu tên danh mục'));
  try {
    const info = db
      .prepare('INSERT INTO categories (name, slug, parent_id) VALUES (?, ?, ?)')
      .run(name, slugify(name), parent_id);
    res.status(201).json(db.prepare('SELECT * FROM categories WHERE id = ?').get(info.lastInsertRowid));
  } catch (e) {
    next(e.code === 'SQLITE_CONSTRAINT_UNIQUE' ? httpError(409, 'Danh mục đã tồn tại') : e);
  }
});

router.put('/:id', requireAdmin, (req, res, next) => {
  const { name, parent_id = null } = req.body;
  if (!name) return next(httpError(400, 'Thiếu tên danh mục'));
  const info = db
    .prepare('UPDATE categories SET name = ?, slug = ?, parent_id = ? WHERE id = ?')
    .run(name, slugify(name), parent_id, req.params.id);
  if (!info.changes) return next(httpError(404, 'Không tìm thấy danh mục'));
  res.json(db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id));
});

router.delete('/:id', requireAdmin, (req, res, next) => {
  const info = db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  if (!info.changes) return next(httpError(404, 'Không tìm thấy danh mục'));
  res.status(204).end();
});

module.exports = router;
