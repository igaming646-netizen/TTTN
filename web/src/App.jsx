import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components';
import { useAuth } from './store';
import Home from './pages/Home';
import Product from './pages/Product';
import Cart from './pages/Cart';
import Checkout, { OrderSuccess } from './pages/Checkout';
import Login from './pages/Login';
import Orders from './pages/Orders';
import Admin from './pages/Admin';

function Guard({ admin, children }) {
  const { user } = useAuth();
  const loc = useLocation();
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="product/:slug" element={<Product />} />
        <Route path="cart" element={<Cart />} />
        <Route path="checkout" element={<Checkout />} />
        <Route path="order-success" element={<OrderSuccess />} />
        <Route path="login" element={<Login />} />
        <Route path="orders" element={<Guard><Orders /></Guard>} />
        <Route path="admin" element={<Guard admin><Admin /></Guard>} />
        <Route path="*" element={<p className="empty">Không tìm thấy trang.</p>} />
      </Route>
    </Routes>
  );
}
