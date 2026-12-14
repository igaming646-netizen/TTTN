# OCOP Store

Ứng dụng cửa hàng trực tuyến giới thiệu và kinh doanh sản phẩm, có chức năng quản trị danh mục, sản phẩm, tồn kho và đơn hàng.

## Công nghệ

- Frontend: React 18, Vite, React Router.
- Backend: Node.js, Express.
- Cơ sở dữ liệu: SQLite với `better-sqlite3`.
- Xác thực: JWT; mật khẩu được băm bằng bcrypt.

## Yêu cầu

- Node.js 22 (khuyến nghị, cùng phiên bản CI).
- npm.

## Chạy môi trường phát triển

Mở hai terminal tại thư mục gốc repository.

### 1. Khởi động API

```bash
cd api
npm ci
```

Tạo file môi trường từ mẫu:

- Windows PowerShell: `Copy-Item .env.example .env`
- macOS/Linux: `cp .env.example .env`

Kiểm tra các biến trong `.env`:

- `PORT=3001`: cổng API.
- `JWT_SECRET`: thay bằng chuỗi bí mật ngẫu nhiên dài, không dùng giá trị mẫu khi triển khai.
- `CORS_ORIGIN=http://localhost:5173`: origin của frontend khi chạy local.
- `DB_PATH`: tùy chọn, đường dẫn tuyệt đối tới SQLite database.
- `BACKUP_DIR`: tùy chọn, thư mục lưu bản sao lưu.

Khởi động:

```bash
npm start
```

API mặc định chạy tại `http://localhost:3001`.

### 2. Khởi động frontend

Ở terminal thứ hai:

```bash
cd web
npm ci
npm run dev
```

Mở địa chỉ Vite hiển thị trong terminal (mặc định `http://localhost:5173`). Vite proxy các request `/api` và `/uploads` tới API ở cổng 3001.

## Dữ liệu mẫu

Chỉ chạy lệnh sau khi đã xác nhận database hiện tại không chứa dữ liệu cần giữ:

```bash
cd api
npm run seed
```

**Cảnh báo:** `npm run seed` chỉ dành cho database local dùng thử. Lệnh sẽ làm mới dữ liệu demo và được bảo vệ bởi `seed-guard.js`: nếu database đã có đơn hàng, khóa idempotency hoặc lịch sử biến động kho, lệnh sẽ từ chối chạy để tránh xóa lịch sử vận hành. Không chạy seed trên database đang sử dụng hoặc môi trường production.

Tài khoản demo được tạo bởi seed:

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Quản trị | `admin@shop.vn` | `admin123` |
| Khách hàng | `khach@shop.vn` | `khach123` |

Đây là thông tin đăng nhập chỉ phục vụ kiểm thử local. Không sử dụng các mật khẩu này khi triển khai thực tế.

Một số thông tin sản phẩm OCOP trong seed được ghi chú là dữ liệu minh họa, chưa được xác minh từ hồ sơ chính thức.

## Kiểm thử và build

Kiểm thử API:

```bash
cd api
npm test
```

Build frontend:

```bash
cd web
npm run build
```

## Sao lưu và khôi phục SQLite

Sao lưu database đang được cấu hình qua `DB_PATH`:

```bash
cd api
npm run backup
```

Mặc định bản sao lưu được lưu trong `api/backups`; có thể đổi bằng `BACKUP_DIR`.

Khôi phục từ một file backup:

```bash
node restore.js <duong-dan-file-backup>
```

Đặt `DB_PATH` trùng với database đích cần khôi phục. **Phải dừng API trước khi khôi phục.** Quy trình tạo bản sao an toàn của database hiện tại nếu file đích tồn tại. Hãy kiểm tra lại dữ liệu và chạy smoke test sau khi khởi động API.

## Lưu ý khi triển khai

- Đặt `NODE_ENV=production`, cấu hình `JWT_SECRET` mạnh và `CORS_ORIGIN` đúng origin frontend. API sẽ từ chối khởi động production nếu thiếu hai biến cấu hình bắt buộc này.
- Dùng ổ lưu trữ bền vững cho SQLite database và thư mục `api/uploads`; không giả định filesystem tạm của nền tảng hosting sẽ giữ dữ liệu sau lần triển khai/restart.
- Không commit file `.env`, database, backup hoặc dữ liệu khách hàng lên Git.
- Không chạy seed trên dữ liệu thực tế.
