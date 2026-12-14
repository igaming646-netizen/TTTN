const fs = require('fs');
const path = require('path');

const src = process.argv[2];
if (!src) {
  console.error('Dùng: node restore.js <đường-dẫn-file-backup>');
  process.exit(1);
}
if (!fs.existsSync(src)) {
  console.error('Không tìm thấy file backup:', src);
  process.exit(1);
}

const dest = path.join(__dirname, 'store.db');
for (const ext of ['', '-wal', '-shm']) {
  const f = dest + ext;
  if (fs.existsSync(f)) fs.unlinkSync(f);
}
fs.copyFileSync(src, dest);
console.log(`Đã phục hồi CSDL từ: ${src}`);
console.log('Khởi động lại server để áp dụng: npm start');