import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { Pagination, ProductCard } from '../components';

export default function Home() {
  const [sp, setSp] = useSearchParams();
  const [cats, setCats] = useState([]);
  const [data, setData] = useState({ items: [], pages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const q = sp.get('q') || '';
  const category = sp.get('category') || '';
  const sort = sp.get('sort') || 'newest';
  const page = Number(sp.get('page')) || 1;

  const set = (patch) => {
    const n = new URLSearchParams(sp);
    Object.entries({ page: '', ...patch }).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k)));
    setSp(n);
  };

  useEffect(() => { api('/categories').then(setCats).catch(() => {}); }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    const qs = new URLSearchParams({ sort, page, limit: 12, ...(q && { q }), ...(category && { category }) });
    api(`/products?${qs}`)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [q, category, sort, page]);

  return (
    <>
      <div className="hero">
        <h1>Thực phẩm tươi, giao tận nhà</h1>
        <p>Rau củ, thịt cá, đồ uống và nhu yếu phẩm mỗi ngày.</p>
      </div>
      <div className="chips">
        <button className={!category ? 'on' : ''} onClick={() => set({ category: '' })}>Tất cả</button>
        {cats.map((c) => (
          <button key={c.id} className={category === c.slug ? 'on' : ''} onClick={() => set({ category: c.slug })}>
            {c.name}
          </button>
        ))}
      </div>
      <div className="toolbar">
        <span className="muted">{q ? `Kết quả cho "${q}"` : 'Sản phẩm'}</span>
        <select value={sort} onChange={(e) => set({ sort: e.target.value })}>
          <option value="newest">Mới nhất</option>
          <option value="price_asc">Giá tăng dần</option>
          <option value="price_desc">Giá giảm dần</option>
          <option value="name">Tên A-Z</option>
        </select>
      </div>
      {error && <p className="err">{error}</p>}
      {loading ? <p className="muted">Đang tải...</p>
        : data.items.length ? <div className="grid">{data.items.map((p) => <ProductCard key={p.id} p={p} />)}</div>
        : !error && <p className="empty">Không có sản phẩm phù hợp.</p>}
      <Pagination page={page} pages={data.pages} onChange={(p) => set({ page: String(p) })} />
    </>
  );
}
