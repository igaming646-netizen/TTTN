const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const bcrypt = require('bcryptjs');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocop-auth-test-'));
process.env.DB_PATH = path.join(tempDir, 'auth.db');
process.env.JWT_SECRET = 'auth-integration-test-secret';

const db = require('../db');
const app = express();
app.use(express.json());
app.use('/api/auth', require('../routes/auth'));
app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
const server = app.listen(0);
const base = new Promise((resolve) => server.once('listening', () => resolve(`http://127.0.0.1:${server.address().port}/api/auth`)));

async function request(pathname, body) {
  const response = await fetch(`${await base}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

test('registration rejects malformed fields without producing server errors', async () => {
  for (const body of [
    null,
    { name: {}, email: 'person@example.com', password: 'secret1' },
    { name: 'Person', email: 'not-an-email', password: 'secret1' },
    { name: 'Person', email: 'person@example.com', password: 123456 },
    { name: 'Person', email: 'person@example.com', password: 'short' },
    { name: 'Person', email: 'person@example.com', password: 'x'.repeat(73) },
  ]) {
    const result = await request('/register', body);
    assert.equal(result.status, 400);
  }
});

test('registration normalizes email and login accepts the normalized address', async () => {
  const created = await request('/register', {
    name: '  Test Buyer  ',
    email: '  Buyer@Example.com ',
    password: 'secret123',
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.user.name, 'Test Buyer');
  assert.equal(created.data.user.email, 'buyer@example.com');
  assert.equal(created.data.user.role, 'khach');
  assert.ok(created.data.token);

  const duplicate = await request('/register', {
    name: 'Another Buyer',
    email: 'BUYER@example.com',
    password: 'secret123',
  });
  assert.equal(duplicate.status, 409);

  const login = await request('/login', {
    email: ' BUYER@example.com ',
    password: 'secret123',
  });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.id, created.data.user.id);
  assert.ok(login.data.token);

  db.prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)').run(
    'Legacy Buyer', 'Legacy@Example.com', bcrypt.hashSync('legacy123', 10)
  );
  const legacyLogin = await request('/login', {
    email: 'legacy@example.com',
    password: 'legacy123',
  });
  assert.equal(legacyLogin.status, 200);
  assert.equal(legacyLogin.data.user.email, 'Legacy@Example.com');

  const legacyDuplicate = await request('/register', {
    name: 'Duplicate Legacy',
    email: 'legacy@example.com',
    password: 'secret123',
  });
  assert.equal(legacyDuplicate.status, 409);
});

test('login rejects malformed credentials with a generic unauthorized response', async () => {
  const malformed = await request('/login', { email: {}, password: {} });
  assert.equal(malformed.status, 401);
  const wrong = await request('/login', { email: 'buyer@example.com', password: 'incorrect' });
  assert.equal(wrong.status, 401);
});

test.after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});
