import { Fragment, useEffect, useState } from 'react';
import { api, money } from '../api';
import { NEXT, STATUS } from '../components';

function useApi(path) {
  const [state, setState] = useState({ data: null, error: '' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    api(path)
      .then((data) => alive && setState({ data, error: '' }))
      .catch((e) => alive && setState({ data: null, error: e.message }));
    return () => { alive = false; };
  }, [path, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

const TABS = { stats: 'Thống kê', categories: 'Danh mục', products: 'Sản phẩm', orders: 'Đơn hàng' };

export default function Admin() {
  const [tab, setTab] = useState('stats');
  return (
    <>
      <div className="section-heading"><div><h2>Trung tâm quản trị</h2><p>Theo dõi hoạt động và quản lý cửa hàng</p></div></div>
      <div className="tabs">
        {Object.entries(TABS).map(([k, v]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{v}</button>
        ))}
      </div>
      {tab === 'stats' && <Stats />}
      {tab === 'categories' && <Categories />}
      {tab === 'products' && <Products />}
      {tab === 'orders' && <Orders />}
    </>
  );
}

function Stats() {
  const { data: s, error } = useApi('/orders/stats');
  if (error) return <p className="err">{error}</p>;
  if (!s) return <p className="muted">Đang tải...</p>;
  return (
    <>
      <div className="stats">
        <div><span>Tổng đơn</span><b>{s.total_orders}</b></div>
        <div><span>Doanh thu (đơn hoàn thành)</span><b>{money(s.revenue)}</b></div>
        {s.by_status.map((x) => <div key={x.status}><span>{STATUS[x.status]}</span><b>{x.count}</b></div>)}
      </div>
      <h3>Sắp hết hàng (≤ 5)</h3>
      {s.low_stock.length ? (
        <table className="table">
          <tbody>{s.low_stock.map((p) => <tr key={p.id}><td>{p.name}</td><td>Còn {p.stock}</td></tr>)}</tbody>
        </table>
      ) : <p className="muted">Không có.</p>}
    </>
  );
}

function Categories() {
  const { data, error, reload } = useApi('/categories');
  const [form, setForm] = useState(null); // null = ẩn, {} = thêm mới, {id,...} = sửa
  const [msg, setMsg] = useState('');

  const save = async (e) => {
    e.preventDefault();
    setMsg('');
    try {
      await api(form.id ? `/categories/${form.id}` : '/categories', {
        method: form.id ? 'PUT' : 'POST',
        body: { name: form.name.trim(), parent_id: form.parent_id || null },
      });
      setForm(null);
      reload();
    } catch (err) { setMsg(err.message); }
  };

  const del = async (c) => {
    if (!window.confirm(`Xóa danh mục "${c.name}"?`)) return;
    setMsg('');
    try { await api(`/categories/${c.id}`, { method: 'DELETE' }); reload(); }
    catch (err) { setMsg(err.message); }
  };

  if (error) return <p className="err">{error}</p>;
  return (
    <>
      <button className="btn" onClick={() => { setMsg(''); setForm({ name: '', parent_id: '' }); }}>
        Thêm danh mục
      </button>
      {form && (
        <form className="form admin-form" onSubmit={save}>
          <label>Tên danh mục<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>Danh mục cha
            <select value={form.parent_id || ''} onChange={(e) => setForm({ ...form, parent_id: e.target.value })}>
              <option value="">— Không có —</option>
              {data?.filter((c) => c.id !== form.id).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          {msg && <p className="err">{msg}</p>}
          <div className="row">
            <button className="btn">Lưu</button>
            <button type="button" className="link" onClick={() => setForm(null)}>Hủy</button>
          </div>
        </form>
      )}
      {!form && msg && <p className="err">{msg}</p>}
      {!data ? <p className="muted">Đang tải...</p> : (
        <div className="scroll">
          <table className="table">
            <thead><tr><th>Tên</th><th>Danh mục cha</th><th>Số SP</th><th /></tr></thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{data.find((x) => x.id === c.parent_id)?.name || '—'}</td>
                  <td>{c.product_count}</td>
                  <td className="actions">
                    <button className="link" onClick={() => { setMsg(''); setForm({ ...c, parent_id: c.parent_id ?? '' }); }}>Sửa</button>
                    <button className="link" onClick={() => del(c)}>Xóa</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const EMPTY = { name: '', category_id: '', price: '', sale_price: '', unit: 'cái', stock: '0', brand: '', image: '', is_active: true };

function Products() {
  const { data, error, reload } = useApi('/products?all=1&limit=100&sort=name');
  const { data: cats } = useApi('/categories');
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState('');

  const edit = (p) => setForm({
    ...p, category_id: p.category_id ?? '', sale_price: p.sale_price ?? '',
    price: String(p.price), stock: String(p.stock), is_active: !!p.is_active,
  });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setMsg('');
    const body = {
      name: form.name.trim(),
      category_id: form.category_id ? Number(form.category_id) : null,
      price: Number(form.price),
      sale_price: form.sale_price === '' ? null : Number(form.sale_price),
      unit: form.unit, stock: Number(form.stock), brand: form.brand, image: form.image, is_active: form.is_active,
    };
    try {
      await api(form.id ? `/products/${form.id}` : '/products', { method: form.id ? 'PUT' : 'POST', body });
      setForm(null);
      reload();
    } catch (err) { setMsg(err.message); }
  };

    const toggle = async (p) => {
    try { await api(`/products/${p.id}`, { method: 'PUT', body: { is_active: !p.is_active } }); reload(); }
    catch (err) { setMsg(err.message); }
  };

  const del = async (p) => {
    if (!window.confirm(`Xóa hẳn sản phẩm "${p.name}"? Không thể hoàn tác.`)) return;
    setMsg('');
    try {
      const result = await api(`/products/${p.id}`, { method: 'DELETE' });
      if (result?.hidden) setMsg(result.message);
      reload();
    } catch (err) { setMsg(err.message); }
  };

  if (error) return <p className="err">{error}</p>;
  return (
    <>
      <button className="btn" onClick={() => { setMsg(''); setForm(EMPTY); }}>Thêm sản phẩm</button>
      {form && (
        <form className="form admin-form" onSubmit={save}>
          <label>Tên<input required value={form.name} onChange={set('name')} /></label>
          <label>Danh mục
            <select value={form.category_id} onChange={set('category_id')}>
              <option value="">— Không —</option>
              {cats?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <div className="two">
            <label>Giá<input required type="number" min="0" value={form.price} onChange={set('price')} /></label>
            <label>Giá KM<input type="number" min="0" value={form.sale_price} onChange={set('sale_price')} /></label>
          </div>
          <div className="two">
            <label>Đơn vị<input value={form.unit} onChange={set('unit')} /></label>
            <label>Tồn kho<input required type="number" min="0" value={form.stock} onChange={set('stock')} /></label>
          </div>
          <label>Thương hiệu<input value={form.brand} onChange={set('brand')} /></label>
          <label>Link ảnh<input value={form.image} onChange={set('image')} /></label>
          {form.id && <label className="check"><input type="checkbox" checked={form.is_active} onChange={set('is_active')} /> Đang bán</label>}
          {msg && <p className="err">{msg}</p>}
          <div className="row">
            <button className="btn">Lưu</button>
            <button type="button" className="link" onClick={() => setForm(null)}>Hủy</button>
          </div>
        </form>
      )}
      {!form && msg && <p className="err">{msg}</p>}
      {!data ? <p className="muted">Đang tải...</p> : (
        <div className="scroll">
          <table className="table">
            <thead><tr><th>Tên</th><th>Danh mục</th><th>Giá</th><th>Kho</th><th>Trạng thái</th><th /></tr></thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.id} className={p.is_active ? '' : 'off'}>
                  <td>{p.name}</td>
                  <td>{p.category_name || '-'}</td>
                  <td>{money(p.sale_price ?? p.price)}</td>
                  <td>{p.stock}</td>
                  <td>{p.is_active ? 'Đang bán' : 'Đã ẩn'}</td>
                  <td className="actions">
                    <button className="link" onClick={() => edit(p)}>Sửa</button>
                    <button className="link" onClick={() => toggle(p)}>{p.is_active ? 'Ẩn' : 'Hiện'}</button>
                    <button className="link" onClick={() => del(p)}>Xóa</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Orders() {
  const [status, setStatus] = useState('');
  const { data, error, reload } = useApi(`/orders?limit=50${status ? `&status=${status}` : ''}`);
  const [open, setOpen] = useState(null);
  const [msg, setMsg] = useState('');

  const toggle = async (id) => {
    if (open?.id === id) return setOpen(null);
    try { setOpen(await api(`/orders/${id}`)); } catch (e) { setMsg(e.message); }
  };
  const change = async (id, s) => {
    if (s === 'huy' && !window.confirm('Hủy đơn và hoàn lại kho?')) return;
    setMsg('');
    try { await api(`/orders/${id}/status`, { method: 'PATCH', body: { status: s } }); setOpen(null); reload(); }
    catch (e) { setMsg(e.message); }
  };

  if (error) return <p className="err">{error}</p>;
  return (
    <>
      <select value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">Tất cả trạng thái</option>
        {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      {msg && <p className="err">{msg}</p>}
      {!data ? <p className="muted">Đang tải...</p> : !data.items.length ? <p className="empty">Chưa có đơn.</p> : (
        <div className="scroll">
          <table className="table">
            <thead><tr><th>Mã</th><th>Khách</th><th>SĐT</th><th>Tổng</th><th>Trạng thái</th><th /></tr></thead>
            <tbody>
              {data.items.map((o) => (
                <Fragment key={o.id}>
                  <tr>
                    <td><button className="link" onClick={() => toggle(o.id)}>#{o.id}</button></td>
                    <td>{o.customer_name}</td>
                    <td>{o.phone}</td>
                    <td>{money(o.total)}</td>
                    <td><span className={`tag ${o.status}`}>{STATUS[o.status]}</span></td>
                    <td className="actions">
                      {NEXT[o.status].map((s) => (
                        <button key={s} className="link" onClick={() => change(o.id, s)}>→ {STATUS[s]}</button>
                      ))}
                    </td>
                  </tr>
                  {open?.id === o.id && (
                    <tr><td colSpan={6} className="detail-row">
                      <div>{open.address} · {open.created_at}</div>
                      <ul>{open.items.map((i) => <li key={i.id}>{i.name} × {i.qty} — {money(i.unit_price * i.qty)}</li>)}</ul>
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
