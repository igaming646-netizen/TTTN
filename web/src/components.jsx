import { useState, useEffect } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { money } from './api';
import { useAuth, useCart } from './store';

export const STATUS = { moi: 'Chờ xác nhận', dang_giao: 'Đang giao', hoan_thanh: 'Hoàn thành', huy: 'Đã hủy' };
export const NEXT = { moi: ['dang_giao', 'huy'], dang_giao: ['hoan_thanh', 'huy'], hoan_thanh: [], huy: [] };

export function Layout() {
  const { user, logout } = useAuth();
  const { count, notice, dismissNotice } = useCart();
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(dismissNotice, 2600);
    return () => window.clearTimeout(timer);
  }, [notice, dismissNotice]);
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
          <Link to="/" className="logo" aria-label="OCOP Store - Trang chủ">OCOP STORE</Link>
          <form onSubmit={search} className="search" role="search">
            <input aria-label="Tìm sản phẩm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Bạn đang tìm đặc sản nào?" />
            <button type="submit">Tìm kiếm</button>
          </form>
          <nav className="nav" aria-label="Điều hướng chính">
            {user?.role === 'admin' && <NavLink to="/admin">Quản trị</NavLink>}
            {user ? (
              <>
                <NavLink to="/orders">Đơn hàng</NavLink>
                <span className="muted" title={user.name}>{user.name}</span>
                <button className="link" onClick={logout}>Thoát</button>
              </>
            ) : (
              <NavLink to="/login">Đăng nhập</NavLink>
            )}
            <Link to="/cart" className="cart">Giỏ hàng{count > 0 && <b>{count}</b>}</Link>
          </nav>
        </div>
      </header>
      <main className="container"><Outlet /></main>
      <div className={`toast${notice ? ' is-visible' : ''}`} role="status" aria-live="polite">
        <span className="toast-mark" aria-hidden="true">✓</span>
        <span>{notice}</span>
        <button type="button" aria-label="Đóng thông báo" onClick={dismissNotice}>×</button>
      </div>
      <footer className="site-footer">
        <div className="container footer-inner">
          <strong>OCOP STORE</strong>
          <span>Kết nối tinh hoa đặc sản địa phương với mọi nhà.</span>
          <span>© {new Date().getFullYear()} OCOP STORE</span>
        </div>
      </footer>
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
  const hasDiscount = p.sale_price != null && p.sale_price < p.price;
  const off = hasDiscount && p.price > 0 ? Math.round((1 - p.sale_price / p.price) * 100) : 0;
  return (
    <div className="card">
      {off > 0 && <span className="badge">-{off}%</span>}
      {p.ocop_stars > 0 && <span className="ocop-badge">OCOP {'★'.repeat(p.ocop_stars)}</span>}
      <Link to={`/product/${p.slug}`} aria-label={`Xem ${p.name}`}>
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
