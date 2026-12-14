const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { requireAdmin, optionalAuth } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { slugify, httpError } = require('../utils');

const SORTS = { newest: 'p.id DESC', price_asc: 'COALESCE(p.sale_price,p.price) ASC', price_desc: 'COALESCE(p.sale_price,p.price) DESC', name: 'p.name ASC' };
const uploadDir = path.resolve(__dirname, '..', 'uploads', 'products');
const removeUploadedFile = (file) => { if (file?.path) fs.promises.unlink(file.path).catch(() => {}); };
const removeLocalImage = (image) => {
  if (typeof image !== 'string' || !image.startsWith('/uploads/products/')) return;
  const target = path.resolve(__dirname, '..', image.replace(/^\/+/, ''));
  if (target.startsWith(`${uploadDir}${path.sep}`)) fs.promises.unlink(target).catch(() => {});
};
const validImageContent = (file) => {
  if (!file?.path) return true;
  const b = fs.readFileSync(file.path);
  if (b.length < 12) return false;
  if (b.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]))) return file.mimetype === 'image/jpeg';
  if (b.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) return file.mimetype === 'image/png';
  if (b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP') return file.mimetype === 'image/webp';
  if (b.toString('ascii',0,3)==='GIF' && (b.toString('ascii',3,6)==='87a' || b.toString('ascii',3,6)==='89a')) return file.mimetype === 'image/gif';
  return false;
};
const normalize = (data) => {
  const b = { ...data };
  for (const key of ['price','stock','ocop_stars']) b[key] = b[key] === '' || b[key] == null ? (key === 'price' ? NaN : 0) : Number(b[key]);
  b.category_id = b.category_id === '' || b.category_id == null ? null : Number(b.category_id);
  b.sale_price = b.sale_price === '' || b.sale_price == null ? null : Number(b.sale_price);
  if (b.is_active !== undefined) b.is_active = b.is_active === true || b.is_active === 1 || b.is_active === 'true' || b.is_active === '1';
  return b;
};
const validate = (b) => {
  if (typeof b.name !== 'string' || !b.name.trim() || !Number.isSafeInteger(b.price) || b.price < 0) return 'Tên hoặc giá không hợp lệ';
  if (b.sale_price != null && (!Number.isSafeInteger(b.sale_price) || b.sale_price < 0 || b.sale_price > b.price)) return 'Giá khuyến mãi không hợp lệ';
  if (!Number.isSafeInteger(b.stock) || b.stock < 0) return 'Tồn kho không hợp lệ';
  if (!Number.isInteger(b.ocop_stars) || ![0,3,4,5].includes(b.ocop_stars)) return 'Hạng sao OCOP phải là 0, 3, 4 hoặc 5';
  if (b.category_id != null && (!Number.isSafeInteger(b.category_id) || b.category_id < 1 || !db.prepare('SELECT 1 FROM categories WHERE id=?').get(b.category_id))) return 'Danh mục không hợp lệ';
  return null;
};
const uniqueSlug = (name, excludeId = 0) => {
  const base = slugify(name) || 'san-pham'; let slug = base, i = 1;
  while (db.prepare('SELECT 1 FROM products WHERE slug=? AND id!=?').get(slug, excludeId)) slug = `${base}-${++i}`;
  return slug;
};

router.get('/', optionalAuth, (req,res) => {
  const { q, category, sort='newest' } = req.query; const showAll = req.query.all && req.user?.role === 'admin';
  const page = Math.max(1,parseInt(req.query.page,10)||1), limit = Math.min(100,Math.max(1,parseInt(req.query.limit,10)||12));
  const where=[], params=[]; if (!showAll) where.push('p.is_active=1');
  if (q) { where.push('(p.name LIKE ? OR p.brand LIKE ? OR p.slug LIKE ?)'); params.push(`%${q}%`,`%${q}%`,`%${slugify(q)}%`); }
  if (category) { where.push('c.slug=?'); params.push(category); }
  const w=where.length?`WHERE ${where.join(' AND ')}`:''; const from=`FROM products p LEFT JOIN categories c ON c.id=p.category_id ${w}`;
  const total=db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...params).n;
  const items=db.prepare(`SELECT p.*,c.name AS category_name ${from} ORDER BY ${SORTS[sort]||SORTS.newest} LIMIT ? OFFSET ?`).all(...params,limit,(page-1)*limit);
  res.json({items,total,page,pages:Math.ceil(total/limit)});
});
router.get('/:idOrSlug',(req,res,next)=>{ const k=req.params.idOrSlug; const p=db.prepare(`SELECT p.*,c.name AS category_name FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE (p.id=? OR p.slug=?) AND p.is_active=1`).get(k,k); p?res.json(p):next(httpError(404,'Không tìm thấy sản phẩm')); });

router.post('/',requireAdmin,upload.single('image'),(req,res,next)=>{
  const b=normalize(req.body||{}); if(req.file){ if(!validImageContent(req.file)){removeUploadedFile(req.file);return next(httpError(400,'Nội dung file không phải ảnh hợp lệ hoặc không khớp định dạng'));} b.image=`/uploads/products/${req.file.filename}`; }
  const err=validate(b); if(err){removeUploadedFile(req.file);return next(httpError(400,err));}
  try { const name=b.name.trim(); const info=db.prepare(`INSERT INTO products(category_id,name,slug,description,price,sale_price,unit,stock,image,brand,origin,producer,ocop_stars,story,is_active) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(b.category_id,name,uniqueSlug(name),b.description??'',b.price,b.sale_price,b.unit??'cái',b.stock,b.image??'',b.brand??'',b.origin??'',b.producer??'',b.ocop_stars,b.story??'',b.is_active===false?0:1); res.status(201).json(db.prepare('SELECT * FROM products WHERE id=?').get(info.lastInsertRowid)); }
  catch(e){removeUploadedFile(req.file);next(e);}
});

router.put('/:id',requireAdmin,upload.single('image'),(req,res,next)=>{
  const cur=db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id); if(!cur){removeUploadedFile(req.file);return next(httpError(404,'Không tìm thấy sản phẩm'));}
  const b=normalize({...cur,...(req.body||{})}); if(req.file){if(!validImageContent(req.file)){removeUploadedFile(req.file);return next(httpError(400,'Nội dung file không phải ảnh hợp lệ hoặc không khớp định dạng'));}b.image=`/uploads/products/${req.file.filename}`;}
  const err=validate(b); if(err){removeUploadedFile(req.file);return next(httpError(400,err));}
  try {
    const update=db.transaction(()=>{
      // Reject stale admin forms instead of overwriting stock decremented by a concurrent order.
      const latest=db.prepare('SELECT stock FROM products WHERE id=?').get(cur.id);
      if(!latest) throw httpError(404,'Không tìm thấy sản phẩm');
      if(latest.stock!==cur.stock) throw httpError(409,'Tồn kho vừa thay đổi do đơn hàng hoặc thao tác khác. Hãy tải lại danh sách rồi cập nhật lại.');
      // Record inventory adjustments and keep stock changes atomic with the product update.
      const delta=b.stock-latest.stock;
      db.prepare(`UPDATE products SET category_id=?,name=?,slug=?,description=?,price=?,sale_price=?,unit=?,stock=?,image=?,brand=?,origin=?,producer=?,ocop_stars=?,story=?,is_active=? WHERE id=?`)
        .run(b.category_id,b.name.trim(),b.name.trim()!==cur.name?uniqueSlug(b.name.trim(),cur.id):cur.slug,b.description,b.price,b.sale_price,b.unit,b.stock,b.image,b.brand,b.origin,b.producer,b.ocop_stars,b.story,b.is_active?1:0,cur.id);
      if(delta!==0) db.prepare('INSERT INTO stock_logs(product_id,change,reason,order_id) VALUES(?,?,?,NULL)').run(cur.id,delta,'dieu_chinh_quan_tri');
    });
    update(); if(req.file&&cur.image!==b.image)removeLocalImage(cur.image); res.json(db.prepare('SELECT * FROM products WHERE id=?').get(cur.id));
  } catch(e){removeUploadedFile(req.file);next(e);}
});
router.delete('/:id',requireAdmin,(req,res,next)=>{
  const p=db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id); if(!p)return next(httpError(404,'Không tìm thấy sản phẩm'));
  const hasHistory = db.prepare(`
    SELECT 1
    FROM (
      SELECT product_id FROM order_items WHERE product_id=?
      UNION ALL
      SELECT product_id FROM stock_logs WHERE product_id=?
    )
    LIMIT 1
  `).get(p.id, p.id);
  if(hasHistory){db.prepare('UPDATE products SET is_active=0 WHERE id=?').run(p.id);return res.json({deleted:false,hidden:true,message:'Sản phẩm đã có lịch sử đơn hàng hoặc biến động kho nên không thể xóa hẳn — đã chuyển sang Đã ẩn để giữ dữ liệu.'});}
  db.prepare('DELETE FROM products WHERE id=?').run(p.id); removeLocalImage(p.image); res.status(204).end();
});
module.exports=router;
