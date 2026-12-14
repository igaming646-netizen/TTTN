const router = require('express').Router();
const db = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { slugify, httpError } = require('../utils');

const validateParent = (id, parentId) => {
  if (parentId == null || parentId === '') return null;
  const parent = Number(parentId);
  if (!Number.isSafeInteger(parent) || parent < 1 || !db.prepare('SELECT 1 FROM categories WHERE id=?').get(parent))
    return httpError(400, 'Danh mục cha không hợp lệ');
  if (Number(id) === parent) return httpError(400, 'Danh mục không thể là danh mục cha của chính nó');
  const cycle = db.prepare(`WITH RECURSIVE descendants(id) AS (
    SELECT id FROM categories WHERE parent_id=?
    UNION ALL SELECT c.id FROM categories c JOIN descendants d ON c.parent_id=d.id
  ) SELECT 1 FROM descendants WHERE id=? LIMIT 1`).get(Number(id), parent);
  if (cycle) return httpError(400, 'Không thể chọn danh mục con làm danh mục cha vì sẽ tạo vòng lặp');
  return null;
};
router.get('/', (_req,res)=>res.json(db.prepare(`SELECT c.*,COUNT(p.id) AS product_count FROM categories c LEFT JOIN products p ON p.category_id=c.id AND p.is_active=1 GROUP BY c.id ORDER BY c.name`).all()));
router.post('/',requireAdmin,(req,res,next)=>{
  const name=typeof req.body.name==='string'?req.body.name.trim():''; const parentId=req.body.parent_id??null;
  if(!name)return next(httpError(400,'Thiếu tên danh mục'));
  const parentError=validateParent(0,parentId); if(parentError)return next(parentError);
  try{const info=db.prepare('INSERT INTO categories(name,slug,parent_id) VALUES(?,?,?)').run(name,slugify(name),parentId===''?null:parentId);res.status(201).json(db.prepare('SELECT * FROM categories WHERE id=?').get(info.lastInsertRowid));}
  catch(e){next(e.code==='SQLITE_CONSTRAINT_UNIQUE'?httpError(409,'Danh mục đã tồn tại'):e);}
});
router.put('/:id',requireAdmin,(req,res,next)=>{
  const name=typeof req.body.name==='string'?req.body.name.trim():''; const parentId=req.body.parent_id??null;
  if(!name)return next(httpError(400,'Thiếu tên danh mục'));
  const current=db.prepare('SELECT id FROM categories WHERE id=?').get(req.params.id); if(!current)return next(httpError(404,'Không tìm thấy danh mục'));
  const parentError=validateParent(current.id,parentId); if(parentError)return next(parentError);
  try{db.prepare('UPDATE categories SET name=?,slug=?,parent_id=? WHERE id=?').run(name,slugify(name),parentId===''?null:parentId,current.id);res.json(db.prepare('SELECT * FROM categories WHERE id=?').get(current.id));}
  catch(e){next(e.code==='SQLITE_CONSTRAINT_UNIQUE'?httpError(409,'Danh mục đã tồn tại'):e);}
});
router.delete('/:id',requireAdmin,(req,res,next)=>{
  const id=Number(req.params.id);
  if(db.prepare('SELECT 1 FROM categories WHERE parent_id=? LIMIT 1').get(id))return next(httpError(409,'Không thể xóa danh mục đang có danh mục con'));
  const info=db.prepare('DELETE FROM categories WHERE id=?').run(id); if(!info.changes)return next(httpError(404,'Không tìm thấy danh mục'));
  res.status(204).end();
});
module.exports=router;
