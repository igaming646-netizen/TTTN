import { useEffect, useState } from 'react';
import { api, money } from '../api';
import { STATUS } from '../components';

export default function Orders() {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/orders/mine').then(setOrders).catch((e) => setError(e.message)); }, []);

  if (error) return <p className="err">{error}</p>;
  if (!orders) return <p className="muted">Đang tải...</p>;
  if (!orders.length) return <p className="empty">Bạn chưa có đơn hàng nào.</p>;
  return (
    <>
      <div className="section-heading"><div><h2>Đơn hàng của tôi</h2><p>Theo dõi trạng thái các đơn hàng gần đây</p></div></div>
      {orders.map((o) => (
        <div key={o.id} className="order">
          <div className="between">
            <b>#{o.id} · {o.created_at}</b>
            <span className={`tag ${o.status}`}>{STATUS[o.status]}</span>
          </div>
          <ul>{o.items.map((i) => <li key={i.id}>{i.name} × {i.qty} — {money(i.unit_price * i.qty)}</li>)}</ul>
          <div className="between"><span className="muted">{o.address}</span><b>{money(o.total)}</b></div>
        </div>
      ))}
    </>
  );
}
