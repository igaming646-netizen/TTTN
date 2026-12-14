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
  const onlyOcop = sp.get('ocop') === '1';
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
    const qs = new URLSearchParams({ sort, page, limit: 12, ...(q && { q }), ...(category && { category }), ...(onlyOcop && { ocop: '1' }) });
    api(`/products?${qs}`)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [q, category, onlyOcop, sort, page]);

  return (
    <>
      <section className="hero">
        <div className="hero-content">
          <span className="eyebrow">Tinh hoa địa phương · Chất lượng Việt</span>
          <h1>Mỗi sản phẩm kể một câu chuyện quê hương.</h1>
          <p>Khám phá đặc sản vùng miền, sản phẩm OCOP và những giá trị bản địa được gìn giữ qua từng sản phẩm.</p>
          <a className="hero-link" href="#products">Khám phá sản phẩm <span aria-hidden="true">→</span></a>
        </div>
      </section>
      <section className="benefits" aria-label="Cam kết mua sắm">
        <div className="benefit"><span className="benefit-mark">✓</span><span><strong>Đặc sản chọn lọc</strong><small>Ưu tiên sản phẩm địa phương chất lượng</small></span></div>
        <div className="benefit"><span className="benefit-mark">⌂</span><span><strong>Rõ nguồn gốc</strong><small>Thông tin xuất xứ minh bạch</small></span></div>
        <div className="benefit"><span className="benefit-mark">♡</span><span><strong>Ủng hộ địa phương</strong><small>Lan tỏa giá trị sản phẩm Việt</small></span></div>
      </section>
      <div className="section-heading">
        <div><h2>Khám phá danh mục</h2><p>Tìm sản phẩm theo nhóm đặc sản bạn yêu thích</p></div>
      </div>
      <div className="chips">
        <button className={!category && !onlyOcop ? 'on' : ''} onClick={() => set({ category: '', ocop: '' })}>Tất cả</button>
        <button className={onlyOcop ? 'on' : ''} aria-pressed={onlyOcop} onClick={() => set({ ocop: onlyOcop ? '' : '1' })}>Sản phẩm OCOP</button>
        {cats.map((c) => (
          <button key={c.id} className={category === c.slug ? 'on' : ''} onClick={() => set({ category: c.slug })}>
            {c.name}
          </button>
        ))}
      </div>
      <div className="section-heading" id="products" style={{ marginTop: 22 }}>
        <div><h2>{onlyOcop ? 'Sản phẩm OCOP' : q ? 'Kết quả tìm kiếm' : 'Sản phẩm nổi bật'}</h2><p>{q ? `Kết quả cho "${q}"` : 'Những sản phẩm đặc sắc từ các vùng miền'}</p></div>
      </div>
      <div className="toolbar">
        <span>{data.items.length ? `${data.items.length} sản phẩm trên trang` : 'Danh sách sản phẩm'}</span>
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
