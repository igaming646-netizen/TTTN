const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const db = require('./db');

const dir = path.resolve(process.env.BACKUP_DIR || path.join(__dirname, 'backups'));
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const file = path.join(dir, `backup-${stamp}.db`);

async function main() {
  try {
    await db.backup(file);
    const check = new Database(file, { readonly: true });
    try {
      const integrity = check.pragma('integrity_check', { simple: true });
      const foreignKeys = check.pragma('foreign_key_check');
      if (integrity !== 'ok' || foreignKeys.length) {
        throw new Error(`Backup verification failed: integrity=${integrity}, foreign_keys=${foreignKeys.length}`);
      }
    } finally { check.close(); }
    console.log(`Backup verified: ${file}`);
  } catch (err) {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    console.error('Backup failed:', err.message);
    process.exitCode = 1;
  } finally { db.close(); }
}

main();
