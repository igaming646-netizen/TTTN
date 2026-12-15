const db = require('./db');

// Seed resets commerce data. Refuse to run when operational history exists,
// rather than deleting order/audit records or failing halfway on foreign keys.
const hasOrders = db.prepare('SELECT EXISTS (SELECT 1 FROM orders) AS found').get().found;
const hasIdempotency = db.prepare('SELECT EXISTS (SELECT 1 FROM idempotency_keys) AS found').get().found;
const hasStockHistory = db.prepare('SELECT EXISTS (SELECT 1 FROM stock_logs) AS found').get().found;

if (hasOrders || hasIdempotency || hasStockHistory) {
  console.error(
    'Seed bị từ chối: database đã có đơn hàng hoặc lịch sử tồn kho/idempotency. ' +
    'Hãy dùng một database local mới, rỗng dành riêng cho dữ liệu demo; không xóa lịch sử vận hành để seed lại.'
  );
  db.close();
  process.exitCode = 1;
} else {
  require('./seed');
}
