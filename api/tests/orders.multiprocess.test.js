const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const Database = require('better-sqlite3');

const API_DIR = path.resolve(__dirname, '..');
const WORKER_SOURCE = String.raw\`
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/orders', require('./routes/orders'));
app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
const server = app.listen(0, '127.0.0.1', () => {
  process.stdout.write(JSON.stringify({ port: server.address().port }) + '\\n');
});
process.on('SIGTERM', () => server.close(() => {
  require('./db').close();
  process.exit(0);
}));
\`;

function startWorker(env) {
  const child = spawn(process.execPath, ['-e', WORKER_SOURCE], {
    cwd: API_DIR,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  const ready = new Promise((resolve, reject) => {
    const lines = readline.createInterface({ input: child.stdout });
    lines.once('line', (line) => {
      try {
        const { port } = JSON.parse(line);
        resolve({ port, base: \`http://127.0.0.1:\${port}/api\` });
      } catch (error) { reject(error); }
    });
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(\`Worker exited before listening (code \${code}): \${stderr}\`)));
  });

  return {
    child,
    ready,
    stop: () => new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once('exit', resolve);
      child.kill();
    }),
  };
}

async function postOrder(base, key, guestId, productId, qty = 1) {
  const response = await fetch(\`\${base}/orders\`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
      'X-Guest-Id': guestId,
    },
    body: JSON.stringify({
      customer_name: 'Concurrent Buyer',
      phone: '0901234567',
      address: 'Concurrency test address',
      items: [{ product_id: productId, qty }],
    }),
  });
  return { status: response.status, data: await response.json() };
}

test('separate API processes serialize idempotent order creation and stock deduction', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-multiprocess-'));
  const dbPath = path.join(dir, 'shared.db');
  const env = { DB_PATH: dbPath, JWT_SECRET: 'multi-process-test-secret' };

  process.env.DB_PATH = dbPath;
  const db = require('../db');
  const sameKeyProductId = Number(db.prepare(
    "INSERT INTO products (name, slug, price, stock, is_active) VALUES ('Same key', 'same-key-product', 100, 10, 1)"
  ).run().lastInsertRowid);
  const limitedStockProductId = Number(db.prepare(
    "INSERT INTO products (name, slug, price, stock, is_active) VALUES ('Limited stock', 'limited-stock-product', 100, 1, 1)"
  ).run().lastInsertRowid);
  db.close();

  const workers = [startWorker(env), startWorker(env)];
  t.after(async () => {
    await Promise.all(workers.map((worker) => worker.stop()));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const [a, b] = await Promise.all(workers.map((worker) => worker.ready));
  const guestId = 'multi-process-guest-0001';

  const replayResults = await Promise.all([
    postOrder(a.base, 'multi-process-same-key-0001', guestId, sameKeyProductId),
    postOrder(b.base, 'multi-process-same-key-0001', guestId, sameKeyProductId),
  ]);
  assert.deepEqual(replayResults.map((result) => result.status).sort(), [200, 201]);
  assert.equal(replayResults[0].data.id, replayResults[1].data.id);

  const stockRaceResults = await Promise.all([
    postOrder(a.base, 'multi-process-stock-key-0001', guestId, limitedStockProductId),
    postOrder(b.base, 'multi-process-stock-key-0002', guestId, limitedStockProductId),
  ]);
  assert.deepEqual(stockRaceResults.map((result) => result.status).sort(), [201, 409]);

  const check = new Database(dbPath, { readonly: true });
  try {
    assert.equal(check.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 2);
    assert.equal(check.prepare('SELECT stock FROM products WHERE id = ?').get(sameKeyProductId).stock, 9);
    assert.equal(check.prepare('SELECT stock FROM products WHERE id = ?').get(limitedStockProductId).stock, 0);
    assert.equal(check.prepare("SELECT COUNT(*) AS n FROM stock_logs WHERE reason = 'dat_hang'").get().n, 2);
    assert.equal(check.prepare('SELECT COUNT(*) AS n FROM idempotency_keys').get().n, 2);
  } finally { check.close(); }
});
