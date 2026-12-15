const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const Database = require('better-sqlite3');

const API_DIR = path.resolve(__dirname, '..');
const WORKER = path.join(API_DIR, 'test-fixtures', 'order-worker.js');

function startWorker(dbPath) {
  const child = spawn(process.execPath, [WORKER], {
    cwd: API_DIR,
    env: {
      ...process.env,
      DB_PATH: dbPath,
      JWT_SECRET: 'multi-process-test-secret',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error(`Worker startup timed out. stdout=${stdout} stderr=${stderr}`));
    }, 10000);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      const match = stdout.match(/READY:(\d+)/);
      if (!match) return;
      clearTimeout(timeout);
      resolve({
        child,
        baseUrl: `http://127.0.0.1:${match[1]}/api`,
        stop: () => new Promise((done) => {
          if (child.exitCode !== null || child.signalCode !== null) return done();
          const finish = () => done();
          child.once('close', finish);
          if (!child.kill()) {
            child.removeListener('close', finish);
            done();
          }
        }),
      });
    });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('exit', (code, signal) => {
      if (stdout.includes('READY:')) return;
      clearTimeout(timeout);
      reject(new Error(`Worker exited before ready (code=${code}, signal=${signal}). ${stderr}`));
    });
  });
}

 
async function patchOrderStatus(baseUrl, orderId, token) {
  const response = await fetch(`${baseUrl}/orders/${orderId}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ status: 'huy' }),
  });
  return { status: response.status, data: await response.json() };
}

async function postOrder(baseUrl, key, guestId, productId, qty = 1) {
  const response = await fetch(`${baseUrl}/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
      'X-Guest-Id': guestId,
    },
    body: JSON.stringify({
      customer_name: 'Concurrent Buyer',
      phone: '0901234567',
      address: 'Multi-process integration test',
      items: [{ product_id: productId, qty }],
    }),
  });
  return { status: response.status, data: await response.json() };
}

test('separate API processes serialize idempotent order creation and stock deduction', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-multiprocess-'));
  const dbPath = path.join(dir, 'shared.db');

  process.env.DB_PATH = dbPath;
  const db = require('../db');
  const sameKeyProductId = Number(db.prepare(
    "INSERT INTO products (name, slug, price, stock, is_active) VALUES ('Same key', 'same-key-product', 100, 10, 1)"
  ).run().lastInsertRowid);
  const limitedStockProductId = Number(db.prepare(
    "INSERT INTO products (name, slug, price, stock, is_active) VALUES ('Limited stock', 'limited-stock-product', 100, 1, 1)"
  ).run().lastInsertRowid);
  const adminId = Number(db.prepare(
    "INSERT INTO users (name, email, password_hash, role) VALUES ('Multi-process Admin', 'multi-process-admin@test.invalid', 'unused', 'admin')"
  ).run().lastInsertRowid);
  const jwt = require('jsonwebtoken');
  const adminToken = jwt.sign({ id: adminId, role: 'admin' }, 'multi-process-test-secret', { expiresIn: '7d' });
  db.close();

  const workers = [];
  t.after(async () => {
    await Promise.all(workers.map((worker) => worker.stop()));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const started = await Promise.all([
    startWorker(dbPath).then((worker) => (workers.push(worker), worker)),
    startWorker(dbPath).then((worker) => (workers.push(worker), worker)),
  ]);
  const [first, second] = started;
  const guestId = 'multi-process-guest-0001';

  const replayResults = await Promise.all([
    postOrder(first.baseUrl, 'multi-process-same-key-0001', guestId, sameKeyProductId),
    postOrder(second.baseUrl, 'multi-process-same-key-0001', guestId, sameKeyProductId),
  ]);
  assert.deepEqual(replayResults.map((result) => result.status).sort(), [200, 201]);
  assert.equal(replayResults[0].data.id, replayResults[1].data.id);

  const stockRaceResults = await Promise.all([
    postOrder(first.baseUrl, 'multi-process-stock-key-0001', guestId, limitedStockProductId),
    postOrder(second.baseUrl, 'multi-process-stock-key-0002', guestId, limitedStockProductId),
  ]);
  assert.deepEqual(stockRaceResults.map((result) => result.status).sort(), [201, 409]);

  const check = new Database(dbPath, { readonly: true });
  try {
    assert.equal(check.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 2);
    assert.equal(check.prepare('SELECT stock FROM products WHERE id = ?').get(sameKeyProductId).stock, 9);
    assert.equal(check.prepare('SELECT stock FROM products WHERE id = ?').get(limitedStockProductId).stock, 0);
    assert.equal(check.prepare("SELECT COUNT(*) AS n FROM stock_logs WHERE reason = 'dat_hang'").get().n, 2);
    assert.equal(check.prepare('SELECT COUNT(*) AS n FROM idempotency_keys').get().n, 2);
  } finally {
    check.close();
  }

  const created = await postOrder(first.baseUrl, 'multi-process-cancel-order-0001', guestId, sameKeyProductId, 2);
  assert.equal(created.status, 201);
  const beforeCancel = new Database(dbPath, { readonly: true });
  try {
    assert.equal(beforeCancel.prepare('SELECT stock FROM products WHERE id = ?').get(sameKeyProductId).stock, 7);
  } finally {
    beforeCancel.close();
  }

  const cancelResults = await Promise.all([
    patchOrderStatus(first.baseUrl, created.data.id, adminToken),
    patchOrderStatus(second.baseUrl, created.data.id, adminToken),
  ]);
  assert.deepEqual(cancelResults.map((result) => result.status).sort(), [200, 400]);

  await Promise.all(workers.map((worker) => worker.stop()));

  const afterCancel = new Database(dbPath, { readonly: true });
  try {
    assert.equal(afterCancel.prepare('SELECT status FROM orders WHERE id = ?').get(created.data.id).status, 'huy');
    assert.equal(afterCancel.prepare('SELECT stock FROM products WHERE id = ?').get(sameKeyProductId).stock, 9);
    assert.equal(afterCancel.prepare("SELECT COUNT(*) AS n FROM stock_logs WHERE reason = 'huy_don' AND order_id = ?").get(created.data.id).n, 1);
  } finally {
    afterCancel.close();
  }
});
