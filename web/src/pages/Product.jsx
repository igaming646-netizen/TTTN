import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, money } from '../api';
import { Img } from '../components';
import { useCart } from '../store';

export default function Product() {
  const { slug } = useParams();
  const { add } = useCart();
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    setP(null); setError(''); setQty(1);
    api(`/products/${slug}`).then(setP).catch((e) => setError(e.message));
  }, [slug]);

  if (error) return <p className="empty">{error}. <Link to="/">Về trang chủ</Link></p>;
  if (!p) return <p className="muted">Đang tải...</p>;

  const price = p.sale_price ?? p.price;
  return (
    <div className="detail">
      <Img p={p} className="big" />
      <div>
        <p className="muted">{p.category_name}{p.brand && ` · ${p.brand}`}</p>
        {p.ocop_stars > 0 && <span className="ocop">OCOP {'★'.repeat(p.ocop_stars)}</span>}
        <h1>{p.name}</h1>
        <div className="price lg">
          <b>{money(price)}</b>
          {p.sale_price != null && p.sale_price < p.price && <s>{money(p.price)}</s>}
          <small>/{p.unit}</small>
        </div>
        {(p.origin || p.producer) && (
          <p className="origin-line">
            {p.origin && <>Xuất xứ: <b>{p.origin}</b></>}
            {p.origin && p.producer && ' · '}
            {p.producer && <>Chủ thể sản xuất: <b>{p.producer}</b></>}
          </p>
        )}
        <p>{p.description || 'Chưa có mô tả.'}</p>
        {p.story && (
          <div className="story">
            <h3>Câu chuyện sản phẩm</h3>
            <p>{p.story}</p>
          </div>
        )}
        <p className="muted">{p.stock > 0 ? `Còn ${p.stock} ${p.unit}` : 'Tạm hết hàng'}</p>
        {p.stock > 0 && (
          <div className="row">
            <div className="qty">
              <button onClick={() => setQty(Math.max(1, qty - 1))}>-</button>
              <span>{qty}</span>
              <button onClick={() => setQty(Math.min(p.stock, qty + 1))}>+</button>
            </div>
            <button className="btn" onClick={() => { add(p, qty); setAdded(true); setTimeout(() => setAdded(false), 1500); }}>
              {added ? 'Đã thêm' : 'Thêm vào giỏ'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
