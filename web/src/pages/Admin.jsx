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
      {stockLogs && (
        <section className="admin-form">
          <div className="row">
            <h3>Lịch sử kho: {stockLogs.product.name}</h3>
            <button type="button" className="link" onClick={() => setStockLogs(null)}>Đóng</button>
          </div>
          {!stockLogs.logs.length ? <p className="muted">Chưa có lịch sử điều chỉnh kho.</p> : (
            <div className="scroll">
              <table className="table">
                <thead><tr><th>Thời điểm</th><th>Biến động</th><th>Tồn trước</th><th>Tồn sau</th><th>Lý do</th><th>Người thực hiện</th></tr></thead>
                <tbody>{stockLogs.logs.map((log) => (
                  <tr key={log.id}>
                    <td>{log.created_at}</td><td>{log.change > 0 ? '+' : ''}{log.change}</td>
                    <td>{log.stock_before ?? '—'}</td><td>{log.stock_after ?? '—'}</td>
                    <td>{log.reason}</td><td>{log.changed_by_name || (log.changed_by ? `#${log.changed_by}` : 'Hệ thống')}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
      )}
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

const EMPTY = { name: '', category_id: '', description: '', price: '', sale_price: '', unit: 'hộp', stock: '0', brand: '', image: '', origin: '', producer: '', ocop_stars: '0', story: '', is_active: true };

function Products() {
  const { data, error, reload } = useApi('/products?all=1&limit=100&sort=name');
  const { data: cats } = useApi('/categories');
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [stockLogs, setStockLogs] = useState(null);

  useEffect(() => {
    if (!imageFile) {
      setImagePreview('');
      return undefined;
    }

    const previewUrl = URL.createObjectURL(imageFile);
    setImagePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [imageFile]);

  const edit = (p) => {
    setImageFile(null);
    setForm({
      ...p, category_id: p.category_id ?? '', sale_price: p.sale_price ?? '',
      description: p.description ?? '', origin: p.origin ?? '', producer: p.producer ?? '',
      story: p.story ?? '', ocop_stars: String(p.ocop_stars ?? 0),
      price: String(p.price), stock: String(p.stock), is_active: !!p.is_active,
    });
  };
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const save = async (e) => {
    e.preventDefault();
    setMsg('');
    const body = {
      name: form.name.trim(), description: form.description.trim(),
      category_id: form.category_id ? Number(form.category_id) : null,
      price: Number(form.price),
      sale_price: form.sale_price === '' ? null : Number(form.sale_price),
      unit: form.unit.trim(), brand: form.brand.trim(),
      origin: form.origin.trim(), producer: form.producer.trim(), ocop_stars: Number(form.ocop_stars),
      story: form.story.trim(), is_active: form.is_active,
    };
    if (!form.id) body.stock = Number(form.stock);
    try {
      const payload = new FormData();
      Object.entries(body).forEach(([key, value]) => {
        payload.append(key, value == null ? '' : String(value));
      });

      if (imageFile) payload.append('image', imageFile);
      else payload.append('image', form.image?.trim() || '');

      await api(form.id ? `/products/${form.id}` : '/products', {
        method: form.id ? 'PUT' : 'POST',
        body: payload,
      });
      setForm(null);
      setImageFile(null);
      reload();
    } catch (err) { setMsg(err.message); }
  };

    const toggle = async (p) => {
    try { await api(`/products/${p.id}`, { method: 'PUT', body: { is_active: !p.is_active } }); reload(); }
    catch (err) { setMsg(err.message); }
  };

  const adjustStock = async (p) => {
    const rawDelta = window.prompt(`Điều chỉnh tồn kho cho "${p.name}". Nhập số dương để tăng, số âm để giảm:`, '1');
    if (rawDelta == null) return;
    const delta = Number(rawDelta);
    if (!Number.isSafeInteger(delta) || delta === 0) {
      setMsg('Số lượng điều chỉnh phải là số nguyên khác 0.');
      return;
    }
    const reason = window.prompt('Lý do điều chỉnh tồn kho:');
    if (reason == null || !reason.trim()) return;
    setMsg('');
    try {
      await api(`/products/${p.id}/stock`, {
        method: 'PATCH',
        body: { delta, reason: reason.trim() },
      });
      reload();
    } catch (err) { setMsg(err.message); }
  };

  const showStockLogs = async (p) => {
    try {
      const logs = await api(`/products/${p.id}/stock-logs`);
      setStockLogs({ product: p, logs });
    } catch (err) { setMsg(err.message); }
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
      <button className="btn" onClick={() => { setMsg(''); setImageFile(null); setForm(EMPTY); }}>Thêm sản phẩm</button>
      {form && (
        <form className="form admin-form product-editor" onSubmit={save}>
          <div className="editor-heading">
            <div><span className="eyebrow">QUẢN LÝ DANH MỤC HÀNG HÓA</span><h3>{form.id ? 'Cập nhật sản phẩm' : 'Thêm sản phẩm mới'}</h3>
              <p>Nhập thông tin sản phẩm và hồ sơ OCOP để hiển thị đầy đủ trên trang chi tiết.</p></div>
            <button type="button" className="link" onClick={() => { setForm(null); setImageFile(null); }}>Đóng</button>
          </div>
          <section className="editor-section">
            <div className="editor-section-title"><b>01</b><div><strong>Thông tin cơ bản</strong><small>Tên gọi, phân loại và mô tả sản phẩm</small></div></div>
            <label>Tên sản phẩm *<input required maxLength="180" placeholder="Ví dụ: Mật ong hoa tràm U Minh Hạ" value={form.name} onChange={set('name')} /></label>
            <label>Danh mục
              <select value={form.category_id} onChange={set('category_id')}>
                <option value="">— Chọn danh mục —</option>
                {cats?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label>Mô tả ngắn<textarea rows="3" placeholder="Giới thiệu đặc điểm nổi bật của sản phẩm..." value={form.description} onChange={set('description')} /></label>
          </section>
          <section className="editor-section">
            <div className="editor-section-title"><b>02</b><div><strong>Giá bán & tồn kho</strong><small>Thông tin phục vụ đặt hàng</small></div></div>
            <div className="two">
              <label>Giá niêm yết (₫) *<input required type="number" min="0" step="1" value={form.price} onChange={set('price')} /></label>
              <label>Giá khuyến mãi (₫)<input type="number" min="0" step="1" value={form.sale_price} onChange={set('sale_price')} /></label>
            </div>
            <div className="two">
              <label>Đơn vị bán<input required placeholder="kg, chai, hộp..." value={form.unit} onChange={set('unit')} /></label>
              <label>Số lượng tồn kho
                <input type="number" min="0" step="1" value={form.stock} readOnly={!!form.id} onChange={set('stock')} />
                {form.id && <small>Không chỉnh tồn kho tại đây. Dùng chức năng “Điều chỉnh kho” trong danh sách để lưu nhật ký.</small>}
              </label>
            </div>
          </section>
          <section className="editor-section">
            <div className="editor-section-title"><b>03</b><div><strong>Thông tin OCOP & nguồn gốc</strong><small>Thông tin nhận diện và minh bạch xuất xứ sản phẩm</small></div></div>
            <div className="two">
              <label>Thương hiệu<input placeholder="Tên thương hiệu (nếu có)" value={form.brand} onChange={set('brand')} /></label>
              <label>Xuất xứ / vùng nguyên liệu<input placeholder="Ví dụ: U Minh Hạ, Cà Mau" value={form.origin} onChange={set('origin')} /></label>
            </div>
            <label>Chủ thể sản xuất<input placeholder="Tên hộ kinh doanh, cơ sở hoặc hợp tác xã" value={form.producer} onChange={set('producer')} /></label>
            <label>Hạng sao OCOP
              <select value={form.ocop_stars} onChange={set('ocop_stars')}>
                <option value="0">Chưa xác định / Không áp dụng</option>
                <option value="3">3 sao</option><option value="4">4 sao</option><option value="5">5 sao</option>
              </select>
            </label>
            <label>Câu chuyện sản phẩm<textarea rows="5" placeholder="Nguồn gốc, quy trình sản xuất, giá trị văn hóa và nét đặc trưng của sản phẩm..." value={form.story} onChange={set('story')} /></label>
          </section>
          <section className="editor-section">
            <div className="editor-section-title"><b>04</b><div><strong>Hình ảnh & hiển thị</strong><small>Ảnh đại diện và trạng thái kinh doanh</small></div></div>
            <label>Chọn ảnh sản phẩm
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => setImageFile(e.target.files?.[0] || null)}
              />
            </label>
            {(imagePreview || form.image) && (
              <div className="image-preview">
                <img
                  src={imagePreview || form.image}
                  alt="Xem trước sản phẩm"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
                <span>{imageFile ? 'Ảnh mới được chọn' : 'Ảnh hiện tại'}</span>
              </div>
            )}
            <label className="check"><input type="checkbox" checked={form.is_active} onChange={set('is_active')} /> Đang kinh doanh và hiển thị trên cửa hàng</label>
          </section>
          {msg && <p className="err">{msg}</p>}
          <div className="editor-actions"><button className="btn">{form.id ? 'Lưu thay đổi' : 'Tạo sản phẩm'}</button><button type="button" className="link" onClick={() => { setForm(null); setImageFile(null); }}>Hủy bỏ</button></div>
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
                    <button className="link" onClick={() => adjustStock(p)}>Điều chỉnh kho</button>
                    <button className="link" onClick={() => showStockLogs(p)}>Lịch sử kho</button>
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
