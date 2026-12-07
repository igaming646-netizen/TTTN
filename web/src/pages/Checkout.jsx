import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';

// randomUUID() chỉ có trên secure context ở một số trình duyệt.
// Khi truy cập bằng IP LAN qua HTTP, dùng getRandomValues() làm phương án dự phòng.
function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

import { api, money } from '../api';
import { useAuth, useCart } from '../store';

export default function Checkout() {
  const { user } = useAuth();
  const { items, total, clear } = useCart();
  const nav = useNavigate();
  const [f, setF] = useState({ customer_name: user?.name || '', phone: '', address: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [idempotencyKey] = useState(createIdempotencyKey);

  if (!items.length) return <Navigate to="/cart" replace />;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const order = await api('/orders', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: { ...f, items: items.map((i) => ({ product_id: i.id, qty: i.qty })) },
      });
      clear();
      nav('/order-success', { state: { order }, replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="form" onSubmit={submit}>
      <h2>Thông tin giao hàng</h2>
      <label>Họ tên<input required autoComplete="name" placeholder="Tên người nhận hàng" value={f.customer_name} onChange={set('customer_name')} /></label>
      <label>Số điện thoại<input required type="tel" autoComplete="tel" inputMode="tel" value={f.phone} onChange={set('phone')} placeholder="Ví dụ: 0901234567" /></label>
      <label>Địa chỉ<textarea required rows={3} autoComplete="street-address" placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành phố" value={f.address} onChange={set('address')} /></label>
      <p className="muted">Thanh toán khi nhận hàng (COD). Tạm tính: <b>{money(total)}</b></p>
      {error && <p className="err">{error}</p>}
      <button className="btn" disabled={busy}>{busy ? 'Đang xử lý...' : 'Xác nhận đặt hàng'}</button>
    </form>
  );
}

export function OrderSuccess() {
  const order = useLocation().state?.order;
  if (!order) return <Navigate to="/" replace />;
  return (
    <div className="form">
      <h2>Đặt hàng thành công</h2>
      <p>Mã đơn: <b>#{order.id}</b></p>
      <p>Tổng thanh toán: <b>{money(order.total)}</b></p>
      <Link to="/" className="btn">Tiếp tục mua sắm</Link>
    </div>
  );
}