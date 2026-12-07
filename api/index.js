const express = require('express');
const cors = require('cors');
const path = require('path');
require('./db');

// Nhận xét mục 3.5: CORS đang mở cho mọi nguồn → giới hạn theo origin của
// giao diện (mặc định cổng dev Vite 5173), cấu hình qua biến môi trường
// CORS_ORIGIN khi triển khai thật.
const ALLOWED_ORIGINS = (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',');

const app = express();
app.use(cors({
  origin(origin, cb) {
    if (!origin || ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
    cb(Object.assign(new Error('CORS: nguồn không được phép'), { status: 403 }));
  },
}));
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/categories', require('./routes/categories'));
app.use('/api/products', require('./routes/products'));
app.use('/api/orders', require('./routes/orders'));

app.use((req, _res, next) => next(Object.assign(new Error('Not found'), { status: 404 })));
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Ảnh tải lên không được vượt quá 5 MB' });
  }
  if (err.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'Chỉ được tải lên một ảnh cho mỗi sản phẩm' });
  }
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Lỗi máy chủ' });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`API chạy tại http://localhost:${PORT}`));