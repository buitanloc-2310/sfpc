# SFPC – Câu lạc bộ Tâm lý Xã hội Sky First (`sfpc.skyfirst.io.vn`)

Cổng thông tin học thuật, nghiên cứu tâm lý xã hội, Hộp thư Tâm lý Ẩn danh & Bảo vệ Trẻ em (111 / 117 / 115), Cú Tri Thức Hybrid Dual-AI (**Gemini + Cloudflare Workers AI**) và Chuyên trang Quản trị No-Code (`/admin/login`, `/admin`), trực thuộc **Hệ sinh thái Sky First**.

## 1. Triển khai 0 VNĐ lên Cloudflare Workers + D1 + R2

```bash
# Bước 1: Cài đặt công cụ Wrangler
npm install

# Bước 2: Tạo cơ sở dữ liệu D1 và dán database_id vào wrangler.jsonc
npx wrangler d1 create sfpc-db

# Bước 3: Khởi tạo toàn bộ bảng dữ liệu trên Cloudflare D1
npm run db:init:remote

# Bước 4: Tạo kho lưu trữ R2

# Bước 5: Gắn các khóa bảo mật (Secrets – không lưu trong code)
npx wrangler secret put SESSION_SECRET
npx wrangler secret put INBOX_ENCRYPTION_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put RESEND_API_KEY

# Bước 6: Triển khai trực tiếp
npm run deploy
```

## 2. Tự động triển khai từ GitHub
1. Đẩy toàn bộ thư mục này lên repository GitHub (nhánh `main`).
2. Vào **GitHub → Settings → Secrets and variables → Actions** và thêm 2 khóa:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
3. Mỗi lần push lên nhánh `main`, GitHub Actions (`.github/workflows/deploy.yml`) sẽ tự động deploy lên Cloudflare Workers.
4. Vào **Cloudflare Dashboard → Workers & Pages → sfpc-skyfirst → Settings → Domains & Routes** và gắn Custom Domain `sfpc.skyfirst.io.vn`.

## 3. Khởi tạo Quản trị Lần đầu
Truy cập `https://sfpc.skyfirst.io.vn/admin/login` để tự thiết lập tài khoản **Chủ nhiệm Tối cao**, **Mã PIN 6 số** và lưu **5 Mã Khôi phục Dự phòng** (hệ thống không sử dụng mật khẩu mặc định).
