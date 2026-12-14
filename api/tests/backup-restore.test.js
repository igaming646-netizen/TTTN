const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const Database = require('better-sqlite3');

const API_DIR = path.resolve(__dirname, '..');
const BACKUP_SCRIPT = path.join(API_DIR, 'backup.js');
const RESTORE_SCRIPT = path.join(API_DIR, 'restore.js');

function run(script, args, env) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: API_DIR,
    env: { ...process.env, ...env },
    encoding: 'utf8'
  });
}

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-backup-restore-'));
  const dbPath = path.join(dir, 'store.db');
  const backupDir = path.join(dir, 'backups');
  const env = { DB_PATH: dbPath, BACKUP_DIR: backupDir };

  const init = run('-e', ["require('./db').close()"], env);
  assert.equal(init.status, 0, `Fixture database initialization failed: ${init.stderr}`);

  const db = new Database(dbPath);
  db.prepare(`
    INSERT INTO products (name, slug, price, stock)
    VALUES ('Mật ong test', 'mat-ong-test', 100000, 5)
  `).run();
  db.close();

  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dir, dbPath, backupDir, env };
}

function readStock(dbPath) {
  const db = new Database(dbPath, { readonly: true });
  try {
    return db.prepare("SELECT stock FROM products WHERE slug = 'mat-ong-test'").get()?.stock;
  } finally { db.close(); }
}

function removeSqliteSidecars(dbPath) {
  for (const suffix of ['-wal', '-shm']) {
    fs.rmSync(`${dbPath}${suffix}`, { force: true });
  }
}

test('backup command creates a database that passes integrity and foreign-key checks', (t) => {
  const f = fixture(t);
  const result = run(BACKUP_SCRIPT, [], f.env);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Backup verified:/);

  const files = fs.readdirSync(f.backupDir).filter((name) => name.endsWith('.db'));
  assert.equal(files.length, 1);
  const backup = new Database(path.join(f.backupDir, files[0]), { readonly: true });
  try {
    assert.equal(backup.pragma('integrity_check', { simple: true }), 'ok');
    assert.deepEqual(backup.pragma('foreign_key_check'), []);
    assert.equal(backup.prepare("SELECT stock FROM products WHERE slug = 'mat-ong-test'").get().stock, 5);
  } finally { backup.close(); }
});

test('restore replaces the database and preserves a verified safety copy', (t) => {
  const f = fixture(t);
  const backupResult = run(BACKUP_SCRIPT, [], f.env);
  assert.equal(backupResult.status, 0, backupResult.stderr || backupResult.stdout);
  const backupPath = path.join(f.backupDir, fs.readdirSync(f.backupDir).find((name) => name.endsWith('.db')));

  const changed = new Database(f.dbPath);
  changed.prepare("UPDATE products SET stock = 1 WHERE slug = 'mat-ong-test'").run();
  assert.equal(changed.prepare("SELECT stock FROM products WHERE slug = 'mat-ong-test'").get().stock, 1);
  changed.close();
  // Simulate a fully stopped API: checkpointed data remains in the main DB and no WAL sidecars remain.
  removeSqliteSidecars(f.dbPath);

  const restored = run(RESTORE_SCRIPT, [backupPath], f.env);
  assert.equal(restored.status, 0, restored.stderr || restored.stdout);
  assert.match(restored.stdout, /Database restored from:/);
  assert.equal(readStock(f.dbPath), 5);

  const safetyPath = restored.stdout.match(/Previous database safety copy: (.+)/)?.[1]?.trim();
  assert.ok(safetyPath && fs.existsSync(safetyPath), 'restore should retain the previous database');
  assert.equal(readStock(safetyPath), 1);
});

test('invalid backup is rejected without modifying the current database', (t) => {
  const f = fixture(t);
  const invalidPath = path.join(f.dir, 'invalid.db');
  fs.writeFileSync(invalidPath, 'not a SQLite database');

  const restored = run(RESTORE_SCRIPT, [invalidPath], f.env);
  assert.notEqual(restored.status, 0);
  assert.match(restored.stderr, /Backup verification failed:/);
  assert.equal(readStock(f.dbPath), 5);
});

test('restore refuses to replace a database while SQLite sidecars exist', (t) => {
  const f = fixture(t);
  const backupResult = run(BACKUP_SCRIPT, [], f.env);
  assert.equal(backupResult.status, 0, backupResult.stderr || backupResult.stdout);
  const backupPath = path.join(f.backupDir, fs.readdirSync(f.backupDir).find((name) => name.endsWith('.db')));

  const changed = new Database(f.dbPath);
  changed.prepare("UPDATE products SET stock = 2 WHERE slug = 'mat-ong-test'").run();
  changed.close();
  fs.writeFileSync(`${f.dbPath}-wal`, 'test-sidecar');

  const restored = run(RESTORE_SCRIPT, [backupPath], f.env);
  assert.notEqual(restored.status, 0);
  assert.match(restored.stderr, /SQLite sidecar exists/);
  fs.rmSync(`${f.dbPath}-wal`, { force: true });
  assert.equal(readStock(f.dbPath), 2);
});
