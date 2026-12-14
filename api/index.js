const express = require('express');
const cors = require('cors');
const path = require('path');
require('./db');

// Nhận xét mục 3.5: CORS đang mở cho mọi nguồn → giới hạn theo origin của
// giao diện (mặc định cổng dev Vite 5173), cấu hình qua biến môi trường
// CORS_ORIGIN khi triển khai thật.
if (process.env.NODE_ENV === 'production' && !process.env.CORS_ORIGIN?.trim()) {
  throw new Error('Thiếu biến môi trường CORS_ORIGIN khi chạy ở production. Khai báo origin của frontend trước khi khởi động.');
}

const ALLOWED_ORIGINS = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

function isLocalNetworkOrigin(origin) {
  if (process.env.NODE_ENV === 'production') return false;

  try {
    const url = new URL(origin);

    if (url.protocol !== 'http:' || url.port !== '5173') return false;

    const parts = url.hostname.split('.');
    if (parts.length !== 4) return false;

    const ip = parts.map(Number);

    if (ip.some(n => !Number.isInteger(n) || n < 0 || n > 255)) {
      return false;
    }

    return (
      ip[0] === 10 ||
      (ip[0] === 192 && ip[1] === 168) ||
      (ip[0] === 172 && ip[1] >= 16 && ip[1] <= 31)
    );
  } catch {
    return false;
  }
}

const app = express();

app.use(cors({
  origin(origin, cb) {
    if (
      !origin ||
      ALLOWED_ORIGINS.includes(origin) ||
      isLocalNetworkOrigin(origin)
    ) {
      return cb(null, true);
    }

    console.log('CORS blocked origin:', origin);
    cb(Object.assign(new Error('CORS: nguồn không được phép'), {
      status: 403,
    }));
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