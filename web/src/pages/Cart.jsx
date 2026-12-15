import { Link } from 'react-router-dom';
import { money } from '../api';
import { useCart } from '../store';

export default function Cart() {
  const { items, setQty, total, totalIsSafe } = useCart();
  if (!items.length) return <p className="empty">Giỏ hàng trống. <Link to="/">Tiếp tục mua sắm</Link></p>;
  return (
    <>
      <div className="section-heading"><div><h2>Giỏ hàng</h2><p>Kiểm tra sản phẩm trước khi đặt hàng</p></div></div>
      <div className="scroll">
        <table className="table">
          <thead><tr><th>Sản phẩm</th><th>Đơn giá</th><th>Số lượng</th><th>Thành tiền</th></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td>{i.name}</td>
                <td>{money(i.price)}/{i.unit}</td>
                <td>
                  <div className="qty">
                    <button onClick={() => setQty(i.id, i.qty - 1)}>-</button>
                    <span>{i.qty}</span>
                    <button onClick={() => setQty(i.id, i.qty + 1)} disabled={i.qty >= i.stock}>+</button>
                  </div>
                </td>
                <td>{Number.isSafeInteger(i.price * i.qty) ? money(i.price * i.qty) : 'Vượt giới hạn'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="summary"><span>Tạm tính</span><b>{totalIsSafe ? money(total) : 'Không hợp lệ'}</b></div>
      {!totalIsSafe ? (
        <p className="err">Tổng tiền giỏ hàng vượt giới hạn tính toán an toàn. Hãy giảm số lượng hoặc bỏ bớt sản phẩm trước khi đặt hàng.</p>
      ) : (
        <Link to="/checkout" className="btn">Đặt hàng</Link>
      )}
    </>
  );
}