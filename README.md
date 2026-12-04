# FreshMart — Website bán hàng tạp hóa

```
shop/
├── api/   Express + SQLite (port 3001)
└── web/   React + Vite   (port 5173)
```

## Yêu cầu
- Node.js 18+

---

## Cài đặt & chạy

### 1. Backend (terminal 1)
```bash
cd api
npm install
npm run seed      # tạo DB + 6 danh mục, 16 sản phẩm, 2 tài khoản
npm start         # http://localhost:3001
```

### 2. Frontend (terminal 2)
```bash
cd web
npm install
npm run dev       # http://localhost:5173
```

Truy cập **http://localhost:5173**

---

## Tài khoản demo
| Vai trò | Email | Mật khẩu |
|---------|-------|----------|
| Admin   | admin@shop.vn | admin123 |
| Khách   | khach@shop.vn | khach123 |

---

## API endpoints

### Auth
| Method | Path | Quyền | Mô tả |
|--------|------|-------|-------|
| POST | /api/auth/register | Công khai | Đăng ký (mặc định vai trò `khach`) |
| POST | /api/auth/login | Công khai | Đăng nhập, trả JWT |

### Danh mục
| Method | Path | Quyền | Mô tả |
|--------|------|-------|-------|
| GET | /api/categories | Công khai | Danh sách kèm số sản phẩm |
| POST | /api/categories | Admin | Thêm danh mục |
| PUT | /api/categories/:id | Admin | Sửa danh mục |
| DELETE | /api/categories/:id | Admin | Xóa danh mục |

### Sản phẩm
| Method | Path | Quyền | Mô tả |
|--------|------|-------|-------|
| GET | /api/products | Công khai | Danh sách. Query: `q`, `category` (slug), `sort`, `page`, `limit` |
| GET | /api/products/:idOrSlug | Công khai | Chi tiết |
| POST | /api/products | Admin | Thêm |
| PUT | /api/products/:id | Admin | Sửa |
| DELETE | /api/products/:id | Admin | Ẩn (xóa mềm) |

### Đơn hàng
| Method | Path | Quyền | Mô tả |
|--------|------|-------|-------|
| POST | /api/orders | Công khai / Đăng nhập | Đặt hàng |
| GET | /api/orders/mine | Đăng nhập | Đơn của tôi |
| GET | /api/orders/:id | Chủ đơn / Admin | Chi tiết đơn |
| GET | /api/orders | Admin | Danh sách. Query: `status`, `page` |
| PATCH | /api/orders/:id/status | Admin | Đổi trạng thái |
| GET | /api/orders/stats | Admin | Thống kê |

Trạng thái đơn: `moi` → `dang_giao` → `hoan_thanh`. Có thể `huy` từ `moi` hoặc `dang_giao` (hoàn lại kho).

---

## Sơ đồ database (SQLite)

```
categories       products              users
─────────────    ──────────────────    ──────────────
id               id                   id
name             category_id  ──────► id
slug             name                 name
parent_id ──┐   slug                  email
            └──► id                   password_hash
                 description          role (khach/admin)
                 price
                 sale_price           orders
                 unit                 ──────────────
                 stock ◄── trừ khi    id
                 image      đặt hàng  user_id ──────► users.id
                 brand                customer_name
                 is_active            phone
                 created_at           address
                                      status
                                      total
              order_items             created_at
              ───────────
              id                      
              order_id ─────────────► orders.id
              product_id ───────────► products.id
              name  (snapshot)
              qty
              unit_price (snapshot)
```

Giá trong `order_items` là snapshot tại thời điểm đặt: sản phẩm thay đổi giá sau không ảnh hưởng lịch sử đơn.

---

## Build production
```bash
cd web && npm run build   # output: web/dist/
```
Trỏ web server (nginx/caddy) vào `web/dist` và reverse proxy `/api` sang `http://localhost:3001`.
