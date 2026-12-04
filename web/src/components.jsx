import { useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { money } from './api';
import { useAuth, useCart } from './store';

export const STATUS = { moi: 'Chờ xác nhận', dang_giao: 'Đang giao', hoan_thanh: 'Hoàn thành', huy: 'Đã hủy' };
export const NEXT = { moi: ['dang_giao', 'huy'], dang_giao: ['hoan_thanh', 'huy'], hoan_thanh: [], huy: [] };

export function Layout() {
  const { user, logout } = useAuth();
  const { count } = useCart();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const search = (e) => {
    e.preventDefault();
    nav(q.trim() ? `/?q=${encodeURIComponent(q.trim())}` : '/');
  };
  return (
    <>
      <header className="header">
        <div className="container bar">
          <Link to="/" className="logo">OCOP STORE</Link>
          <form onSubmit={search} className="search">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm sản phẩm..." />
            <button>Tìm</button>
          </form>
          <nav className="nav">
            {user?.role === 'admin' && <Link to="/admin">Quản trị</Link>}
            {user ? (
              <>
                <Link to="/orders">Đơn hàng</Link>
                <span className="muted">{user.name}</span>
                <button className="link" onClick={logout}>Thoát</button>
              </>
            ) : (
              <Link to="/login">Đăng nhập</Link>
            )}
            <Link to="/cart" className="cart">Giỏ hàng{count > 0 && <b>{count}</b>}</Link>
          </nav>
        </div>
      </header>
      <main className="container"><Outlet /></main>
    </>
  );
}

export const Img = ({ p, className }) =>
  p.image
    ? <img className={className} src={p.image} alt={p.name} loading="lazy" />
    : <div className={`ph ${className || ''}`}>{p.name[0]}</div>;

export function ProductCard({ p }) {
  const { add } = useCart();
  const price = p.sale_price ?? p.price;
  const off = p.sale_price ? Math.round((1 - p.sale_price / p.price) * 100) : 0;
  return (
    <div className="card">
      {off > 0 && <span className="badge">-{off}%</span>}
      {p.ocop_stars > 0 && <span className="ocop-badge">OCOP {'★'.repeat(p.ocop_stars)}</span>}
      <Link to={`/product/${p.slug}`}>
        <Img p={p} className="thumb" />
        <h3>{p.name}</h3>
      </Link>
      <div className="price">
        <b>{money(price)}</b>
        {off > 0 && <s>{money(p.price)}</s>}
        <small>/{p.unit}</small>
      </div>
      <button className="btn" disabled={p.stock < 1} onClick={() => add(p)}>
        {p.stock < 1 ? 'Hết hàng' : 'Thêm vào giỏ'}
      </button>
    </div>
  );
}

export const Pagination = ({ page, pages, onChange }) =>
  pages > 1 && (
    <div className="pager">
      <button disabled={page <= 1} onClick={() => onChange(page - 1)}>Trước</button>
      <span>{page} / {pages}</span>
      <button disabled={page >= pages} onClick={() => onChange(page + 1)}>Sau</button>
    </div>
  );
