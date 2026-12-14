const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const sourceArg = process.argv[2];
if (!sourceArg) {
  console.error('Dùng: node restore.js <đường-dẫn-file-backup>');
  process.exit(1);
}

const source = path.resolve(sourceArg);
const destination = path.join(__dirname, 'store.db');
const staged = `${destination}.restore-${process.pid}`;

if (!fs.existsSync(source) || !fs.statSync(source).isFile()) {
  console.error('Không tìm thấy file backup hợp lệ:', source);
  process.exit(1);
}
if (fs.existsSync(destination) && fs.realpathSync(source) === fs.realpathSync(destination)) {
  console.error('File backup không được trùng với CSDL đang sử dụng.');
  process.exit(1);
}

const validateDatabase = (file) => {
  const candidate = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const integrity = candidate.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') throw new Error(`integrity_check thất bại: ${integrity}`);
    const foreignKeyErrors = candidate.pragma('foreign_key_check');
    if (foreignKeyErrors.length) throw new Error(`Backup có ${foreignKeyErrors.length} lỗi khóa ngoại`);
    const required = ['products', 'orders', 'order_items', 'users', 'categories'];
    const tables = candidate.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name);
    const missing = required.filter((name) => !tables.includes(name));
    if (missing.length) throw new Error(`Backup thiếu bảng: ${missing.join(', ')}`);
  } finally {
    candidate.close();
  }
};

(async () => {
  try {
    // The API must be stopped before this script runs.
    validateDatabase(source);

    fs.copyFileSync(source, staged);
    validateDatabase(staged);

    if (fs.existsSync(destination)) {
      const current = new Database(destination);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const safety = path.join(__dirname, 'backups', `pre-restore-${stamp}.db`);
      fs.mkdirSync(path.dirname(safety), { recursive: true });
      try {
        await current.backup(safety);
      } finally {
        current.close();
      }
      console.log(`Đã tạo bản sao an toàn trước khi phục hồi: ${safety}`);
    }

    for (const suffix of ['-wal', '-shm']) {
      const sidecar = destination + suffix;
      if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
    }
    fs.renameSync(staged, destination);
    console.log(`Đã phục hồi CSDL từ: ${source}`);
    console.log('Khởi động lại API để áp dụng.');
  } catch (error) {
    console.error('Phục hồi thất bại. Nếu đã tạo bản sao an toàn, có thể dùng bản sao đó để khôi phục:', error.message);
    process.exitCode = 1;
  } finally {
    if (fs.existsSync(staged)) fs.unlinkSync(staged);
  }
})();
