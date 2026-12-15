import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from './api';

const load = (k, d) => {
  try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; }
};

const cartKey = (user) => `cart:${user?.id ?? 'guest'}`;

const AuthCtx = createContext();
const CartCtx = createContext();
export const useAuth = () => useContext(AuthCtx);
export const useCart = () => useContext(CartCtx);

export function Providers({ children }) {
  const [user, setUser] = useState(() => load('user', null));
  const [items, setItems] = useState(() => load(cartKey(load('user', null)), []));
  const [notice, setNotice] = useState('');
  const prevKey = useRef(cartKey(user));
  const skipSave = useRef(false);

  useEffect(() => {
    const key = cartKey(user);
    if (key !== prevKey.current) {
      prevKey.current = key;
      skipSave.current = true;
      setItems(load(key, []));
    }
  }, [user]);

  useEffect(() => {
    if (skipSave.current) { skipSave.current = false; return; }
    localStorage.setItem(cartKey(user), JSON.stringify(items));
  }, [items, user]);

  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
  };
  useEffect(() => {
    window.addEventListener('auth:expired', logout);
    return () => window.removeEventListener('auth:expired', logout);
  }, []);

  const authenticate = (path) => async (body) => {
    const { user: u, token } = await api(path, { method: 'POST', body });
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(u));
    setUser(u);
  };

  const dismissNotice = useCallback(() => setNotice(''), []);
  const add = (p, qty = 1) => {
    setItems((cur) => {
      const ex = cur.find((i) => i.id === p.id);
      const next = Math.min((ex?.qty || 0) + qty, p.stock);
      const line = { id: p.id, name: p.name, unit: p.unit, price: p.sale_price ?? p.price, stock: p.stock, qty: next };
      return ex ? cur.map((i) => (i.id === p.id ? line : i)) : [...cur, line];
    });
    setNotice(`${p.name} đã được thêm vào giỏ hàng.`);
  };
  const setQty = (id, qty) =>
    setItems((cur) =>
      cur.flatMap((i) => (i.id !== id ? [i] : qty < 1 ? [] : [{ ...i, qty: Math.min(qty, i.stock) }]))
    );

  const total = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const totalIsSafe = items.every((item) =>
    Number.isSafeInteger(item.price) &&
    Number.isSafeInteger(item.qty) &&
    item.price >= 0 &&
    item.qty > 0 &&
    Number.isSafeInteger(item.price * item.qty)
  ) && Number.isSafeInteger(total) && total >= 0;

  const cart = {
    items, add, setQty, notice, dismissNotice, total, totalIsSafe,
    clear: () => setItems([]),
    count: items.reduce((s, i) => s + i.qty, 0),
  };
  const auth = { user, logout, login: authenticate('/auth/login'), register: authenticate('/auth/register') };

  return (
    <AuthCtx.Provider value={auth}>
      <CartCtx.Provider value={cart}>{children}</CartCtx.Provider>
    </AuthCtx.Provider>
  );
}