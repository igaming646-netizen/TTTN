const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const src = process.argv[2] ? path.resolve(process.argv[2]) : '';
const dest = path.resolve(process.env.DB_PATH || path.join(__dirname, 'store.db'));

if (!src) { console.error('Usage: node restore.js <backup-file>'); process.exit(1); }
if (!fs.existsSync(src) || !fs.statSync(src).isFile()) { console.error('Backup file not found:', src); process.exit(1); }
if (path.resolve(src) === path.resolve(dest)) { console.error('Source and destination must be different files'); process.exit(1); }

let check;
try {
  check = new Database(src, { readonly: true, fileMustExist: true });
  const integrity = check.pragma('integrity_check', { simple: true });
  const foreignKeys = check.pragma('foreign_key_check');
  if (integrity !== 'ok' || foreignKeys.length) throw new Error(`Invalid backup: integrity=${integrity}, foreign_keys=${foreignKeys.length}`);
} catch (error) {
  console.error('Backup verification failed:', error.message);
  if (check) check.close();
  process.exit(1);
}
check.close();

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const staged = `${dest}.restore-${stamp}.tmp`;
const safety = `${dest}.before-restore-${stamp}.bak`;

try {
  fs.copyFileSync(src, staged, fs.constants.COPYFILE_EXCL);
  const stagedDb = new Database(staged, { readonly: true });
  try {
    if (stagedDb.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('Staged database failed integrity_check');
    if (stagedDb.pragma('foreign_key_check').length) throw new Error('Staged database failed foreign_key_check');
  } finally { stagedDb.close(); }

  if (fs.existsSync(dest)) {
    fs.copyFileSync(dest, safety, fs.constants.COPYFILE_EXCL);
    const current = new Database(safety, { readonly: true });
    try {
      if (current.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('Current database backup failed integrity_check');
      if (current.pragma('foreign_key_check').length) throw new Error('Current database backup failed foreign_key_check');
    } finally { current.close(); }
  }

  // Restore must run while the API process is stopped; never unlink a live WAL database.
  for (const ext of ['-wal', '-shm']) {
    const sidecar = `${dest}${ext}`;
    if (fs.existsSync(sidecar)) throw new Error(`SQLite sidecar exists (${sidecar}). Stop the API and retry; no files were replaced.`);
  }
  // Windows cannot reliably rename a staged file over an existing destination.
  // Move the live file aside first, then atomically place the verified staged file.
  const displaced = `${dest}.replaced-${stamp}.tmp`;
  let movedCurrent = false;
  if (fs.existsSync(dest)) {
    fs.renameSync(dest, displaced);
    movedCurrent = true;
  }

  try {
    fs.renameSync(staged, dest);
  } catch (replaceError) {
    if (movedCurrent && !fs.existsSync(dest)) fs.renameSync(displaced, dest);
    throw replaceError;
  }

  if (movedCurrent && fs.existsSync(displaced)) fs.unlinkSync(displaced);
  console.log(`Database restored from: ${src}`);
  if (fs.existsSync(safety)) console.log(`Previous database safety copy: ${safety}`);
  console.log('Start the API and run a smoke test.');
} catch (error) {
  console.error('Restore failed:', error.message);
  process.exitCode = 1;
} finally {
  if (fs.existsSync(staged)) fs.unlinkSync(staged);
}
