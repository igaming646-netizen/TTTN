import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../store';

export default function Login() {
  const { login, register } = useAuth();
  const nav = useNavigate();
  const from = useLocation().state?.from || '/';
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await (mode === 'login' ? login({ email: f.email, password: f.password }) : register(f));
      nav(from, { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form className="form" onSubmit={submit}>
      <h2>{mode === 'login' ? 'Đăng nhập' : 'Đăng ký'}</h2>
      {mode === 'register' && <label>Họ tên<input required autoComplete="name" placeholder="Nhập họ và tên của bạn" value={f.name} onChange={set('name')} /></label>}
      <label>Email<input required type="email" autoComplete="email" inputMode="email" placeholder="vidu@email.com" value={f.email} onChange={set('email')} /></label>
      <label>Mật khẩu<input required type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={6} placeholder={mode === 'login' ? 'Nhập mật khẩu của bạn' : 'Ít nhất 6 ký tự'} value={f.password} onChange={set('password')} /></label>
      {error && <p className="err">{error}</p>}
      <button className="btn" disabled={busy}>{mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}</button>
      <button type="button" className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>
        {mode === 'login' ? 'Chưa có tài khoản? Đăng ký' : 'Đã có tài khoản? Đăng nhập'}
      </button>
    </form>
  );
}
