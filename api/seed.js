const bcrypt = require('bcryptjs');
const db = require('./db');
const { slugify } = require('./utils');

db.exec('DELETE FROM order_items; DELETE FROM orders; DELETE FROM products; DELETE FROM categories; DELETE FROM users;');

const cats = ['Rau củ quả', 'Thịt cá trứng', 'Đồ uống', 'Bánh kẹo', 'Gia vị', 'Đồ gia dụng', 'Đặc sản OCOP'];
const insCat = db.prepare('INSERT INTO categories (name, slug) VALUES (?, ?)');
const catId = {};
cats.forEach((n) => (catId[n] = insCat.run(n, slugify(n)).lastInsertRowid));

// [tên, danh mục, giá, giá KM, đơn vị, tồn, thương hiệu, ảnh]
const products = [
  ['Cà chua', 'Rau củ quả', 28000, 24000, 'kg', 50, '', 'https://images.unsplash.com/photo-1546094096-0df4bcaaa337?w=400&q=80'],
  ['Cà rốt Đà Lạt', 'Rau củ quả', 22000, null, 'kg', 40, '', 'https://images.unsplash.com/photo-1598170845058-32b9d6a5da37?w=400&q=80'],
  ['Rau muống', 'Rau củ quả', 12000, null, 'bó', 60, '', 'https://images.unsplash.com/photo-1576045057995-568f588f82fb?w=400&q=80'],
  ['Thịt ba rọi heo', 'Thịt cá trứng', 135000, 125000, 'kg', 25, '', 'https://images.unsplash.com/photo-1529193591184-b1d58069ecdd?w=400&q=80'],
  ['Ức gà phi lê', 'Thịt cá trứng', 85000, null, 'kg', 30, '', 'https://images.unsplash.com/photo-1604503468506-a8da13d82791?w=400&q=80'],
  ['Trứng gà (vỉ 10)', 'Thịt cá trứng', 38000, null, 'vỉ', 45, 'Ba Huân', 'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?w=400&q=80'],
  ['Nước ngọt Coca-Cola 330ml', 'Đồ uống', 10000, 9000, 'lon', 200, 'Coca-Cola', 'https://images.unsplash.com/photo-1554866585-cd94860890b7?w=400&q=80'],
  ['Nước suối Aquafina 500ml', 'Đồ uống', 6000, null, 'chai', 300, 'Aquafina', 'https://images.unsplash.com/photo-1548839140-29a749e1cf4d?w=400&q=80'],
  ['Sữa tươi Vinamilk 1L', 'Đồ uống', 33000, 31000, 'hộp', 80, 'Vinamilk', 'https://images.unsplash.com/photo-1563636619-e9143da7973b?w=400&q=80'],
  ['Bánh Oreo', 'Bánh kẹo', 18000, null, 'gói', 90, 'Oreo', 'https://images.unsplash.com/photo-1558961363-fa8fdf82db35?w=400&q=80'],
  ['Snack Oishi tôm cay', 'Bánh kẹo', 6000, null, 'gói', 150, 'Oishi', 'https://images.unsplash.com/photo-1566478989037-eec170784d0b?w=400&q=80'],
  ['Nước mắm Nam Ngư 500ml', 'Gia vị', 42000, 39000, 'chai', 70, 'Nam Ngư', 'https://images.unsplash.com/photo-1617093727343-374698b1b08d?w=400&q=80'],
  ['Muối i-ốt 500g', 'Gia vị', 7000, null, 'gói', 100, '', 'https://images.unsplash.com/photo-1518110925495-5fe2fda0442c?w=400&q=80'],
  ['Dầu ăn Simply 1L', 'Gia vị', 62000, null, 'chai', 5, 'Simply', 'https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=400&q=80'],
  ['Nước rửa chén Sunlight 750g', 'Đồ gia dụng', 36000, 33000, 'chai', 60, 'Sunlight', 'https://images.unsplash.com/photo-1585421514738-01798e348b17?w=400&q=80'],
  ['Giấy vệ sinh Pulppy (10 cuộn)', 'Đồ gia dụng', 55000, null, 'lốc', 0, 'Pulppy', 'https://images.unsplash.com/photo-1584556812952-905ffd0c611a?w=400&q=80'],
];
const insP = db.prepare(`INSERT INTO products (category_id, name, slug, price, sale_price, unit, stock, brand, image)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
products.forEach(([n, c, p, sp, u, s, b, img]) => insP.run(catId[c], n, slugify(n), p, sp, u, s, b, img));

// ----- Sản phẩm OCOP mẫu (Ưu tiên 2) -----
// DỮ LIỆU MINH HỌA cho mục đích demo/báo cáo: tên, chủ thể sản xuất, câu
// chuyện sản phẩm và hạng sao được viết mô phỏng theo thực tế, KHÔNG phải
// dữ liệu chính thức được xác minh từ hồ sơ OCOP. Cần thay bằng dữ liệu
// thật (và ảnh thật) trước khi đưa vào môi trường thực tế hoặc trình bày
// như dữ liệu chính thức.
// [tên, giá, giá KM, đơn vị, tồn, ảnh, xuất xứ, chủ thể sản xuất, hạng sao, câu chuyện sản phẩm]
const ocop = [
  [
    'Nước mắm Phú Quốc 40 độ đạm 500ml', 145000, 129000, 'chai', 40,
    'https://images.unsplash.com/photo-1617093727343-374698b1b08d?w=400&q=80',
    'Phú Quốc, Kiên Giang', 'Công ty CP Nước mắm Phú Quốc Huỳnh Khoa', 4,
    'Nước mắm được ủ chượp từ cá cơm than Phú Quốc trong thùng gỗ truyền thống suốt 12 tháng, cho ra loại nước mắm nhỉ cốt đầu với độ đạm 40, màu cánh gián và hương vị đậm đà đặc trưng của vùng biển đảo Phú Quốc.',
  ],
  [
    'Chè Tân Cương Thái Nguyên đặc sản 200g', 180000, 159000, 'hộp', 35,
    'https://images.unsplash.com/photo-1544787219-7f47ccb76574?w=400&q=80',
    'Tân Cương, Thái Nguyên', 'HTX Chè Tân Cương Hoàng Bình', 5,
    'Chè được hái theo tiêu chuẩn một tôm hai lá từ vùng đất Tân Cương nổi tiếng, sao bằng phương pháp thủ công trên chảo gang giữ trọn hương cốm, vị chát dịu và hậu ngọt sâu đặc trưng của chè Thái Nguyên.',
  ],
  [
    'Mật ong rừng U Minh Hạ 500ml', 210000, null, 'chai', 25,
    'https://images.unsplash.com/photo-1587049352846-4a222e784d38?w=400&q=80',
    'U Minh Hạ, Cà Mau', 'HTX Mật ong U Minh Hạ', 4,
    'Mật ong nguyên chất được lấy từ các tổ ong tràm trong rừng U Minh Hạ, nơi hoa tràm nở rộ quanh năm. Mật có màu vàng sậm, vị ngọt thanh và hương thơm đặc trưng của hoa tràm rừng ngập mặn.',
  ],
  [
    'Hạt điều rang muối Bình Phước 500g', 165000, 149000, 'hộp', 50,
    'https://images.unsplash.com/photo-1563412885-139e4045ec52?w=400&q=80',
    'Bình Phước', 'Công ty TNHH Hạt điều Gia Bảo', 3,
    'Hạt điều được tuyển chọn từ vùng nguyên liệu Bình Phước, rang bằng muối biển theo công thức riêng, giữ được độ giòn bùi tự nhiên và không sử dụng chất bảo quản.',
  ],
];
const insO = db.prepare(`INSERT INTO products
  (category_id, name, slug, price, sale_price, unit, stock, image, origin, producer, ocop_stars, story)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
ocop.forEach(([n, p, sp, u, s, img, origin, producer, stars, story]) =>
  insO.run(catId['Đặc sản OCOP'], n, slugify(n), p, sp, u, s, img, origin, producer, stars, story));

const insU = db.prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)');
insU.run('Quản trị', 'admin@shop.vn', bcrypt.hashSync('admin123', 10), 'admin');
insU.run('Khách demo', 'khach@shop.vn', bcrypt.hashSync('khach123', 10), 'khach');

console.log(`Seed xong: ${cats.length} danh mục, ${products.length + ocop.length} sản phẩm (gồm ${ocop.length} sản phẩm OCOP), 2 tài khoản`);
