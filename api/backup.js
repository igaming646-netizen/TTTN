const path = require('path');
const fs = require('fs');
const db = require('./db');

const dir = path.join(__dirname, 'backups');
fs.mkdirSync(dir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const file = path.join(dir, `backup-${stamp}.db`);

db.backup(file)
  .then(() => {
    console.log(`Đã sao lưu CSDL vào: ${file}`);
    process.exit(0);
  })
  .catch((err) => {
    console.error('Sao lưu thất bại:', err.message);
    process.exit(1);
  });