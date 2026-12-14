const BASE = 'http://localhost:3001';
async function j(path, opts) {
  const r = await fetch(BASE + path, opts || {});
  const t = await r.text();
  let d = null;
  try { d = JSON.parse(t); } catch (e) {}
  return { status: r.status, data: d, text: t.slice(0, 300) };
}
(async () => {
  let r = await j('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@shop.vn', password: 'admin123' }) });
  console.log('LOGIN', r.status, r.data && r.data.user && r.data.user.role);
  const admin = r.data && r.data.token;
  r = await j('/api/categories');
  console.log('CATS', r.status, 'n=' + (r.data ? r.data.length : 'null'));
  r = await j('/api/products?limit=100');
  console.log('PRODUCTS total=' + (r.data && r.data.total));
  const items = (r.data && r.data.items) || [];
  console.log('IDS', items.map((p) => p.id).join(','));
  r = await j('/api/orders');
  console.log('ORDERS no auth', r.status, JSON.stringify(r.data));
  const first = items[0];
  r = await j('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_name: 'Test Khach', phone: '+841234567890', address: '123 Test', items: [{ product_id: first.id, qty: 2 }] }) });
  console.log('CREATE ORDER', r.status, r.text);
  const id = r.data && r.data.id;
  r = await j('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', 'idempotency-key': 'k-test-1' }, body: JSON.stringify({ customer_name: 'Test Khach', phone: '+841234567890', address: '123 Test', items: [{ product_id: first.id, qty: 2 }] }) });
  console.log('IDEMPOTENT REPLAY', r.status, r.data && r.data.id);
  r = await j('/api/orders/' + id + '/status', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + admin }, body: JSON.stringify({ status: 'dang_giao' }) });
  console.log('STATUS CHANGE', r.status, r.text);
  r = await j('/api/products/' + first.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + admin } });
  console.log('DELETE USED PRODUCT', r.status, r.text);
  r = await j('/api/products/' + first.id);
  console.log('GET DELETED/HIDDEN PRODUCT', r.status, r.text);
  const cand = items[items.length - 1];
  r = await j('/api/products/' + cand.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + admin } });
  console.log('DELETE UNUSED PRODUCT', r.status, r.text);
  r = await j('/api/products', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + admin }, body: JSON.stringify({ name: 'San pham test', price: 1000, stock: 5, category_id: 1 }) });
  console.log('CREATE PRODUCT', r.status, r.text);
  r = await j('/api/products?limit=5&sort=price_asc');
  console.log('SORTED PRODUCTS', r.status, r.text);
})();
