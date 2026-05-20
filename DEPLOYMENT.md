# Hướng Dẫn Đưa Hệ Thống Họp Không Giấy Tờ Ea Kar Vào Sử Dụng

## 1. Kiến trúc khuyến nghị

Triển khai bản vận hành theo mô hình:

- Netlify: chạy giao diện React và API serverless qua `netlify/functions/api.ts`.
- Supabase: lưu dữ liệu kỳ họp, tài liệu, tài khoản đại biểu/khách mời, trạng thái điểm danh, biểu quyết và cấu hình.
- Google Drive: lưu file tài liệu thật trong folder Drive đã chia sẻ.

Không nên dùng SQLite khi đưa lên Netlify, vì filesystem của serverless không phù hợp để lưu dữ liệu lâu dài. SQLite chỉ nên dùng để chạy thử local.

## 2. Chuẩn bị Supabase

1. Tạo project Supabase.
2. Mở SQL Editor.
3. Chạy toàn bộ nội dung trong `supabase-schema.sql`.
4. Vào Project Settings -> API, lấy:
   - `SUPABASE_URL`
   - `service_role key`
5. Dùng `service_role key` cho biến `SUPABASE_SERVICE_ROLE_KEY` trên Netlify.

Lưu ý: `SUPABASE_SERVICE_ROLE_KEY` chỉ đặt ở biến môi trường server, không đưa vào code frontend.

## 3. Chuẩn bị Google Drive

1. Tạo Google Cloud service account.
2. Bật Google Drive API cho project Google Cloud.
3. Tạo JSON key cho service account.
4. Mở folder Drive tài liệu:
   `1UEm5D--9vK95TJwk2U41581iNj_pnl2f`
5. Share folder này trực tiếp cho email service account với quyền Editor.
6. Đưa JSON key vào Netlify bằng một trong hai cách:
   - `GOOGLE_SERVICE_ACCOUNT_JSON`: paste JSON một dòng.
   - hoặc `GOOGLE_SERVICE_ACCOUNT_BASE64`: encode JSON sang base64.

Sau khi deploy, kiểm tra:

```text
https://ten-site.netlify.app/api/drive/status
```

Kết quả đúng phải có:

```json
{
  "configured": true,
  "serviceAccountEmail": "...@....iam.gserviceaccount.com"
}
```

## 4. Biến môi trường cần đặt trên Netlify

Vào Netlify -> Site configuration -> Environment variables và thêm:

```env
SUPABASE_URL="..."
SUPABASE_SERVICE_ROLE_KEY="..."

GOOGLE_DRIVE_FOLDER_ID="1UEm5D--9vK95TJwk2U41581iNj_pnl2f"
GOOGLE_SERVICE_ACCOUNT_JSON="{...}"
GOOGLE_SERVICE_ACCOUNT_BASE64=""
MAX_UPLOAD_BYTES="52428800"

ADMIN_USERNAME="Admin"
ADMIN_PASSWORD="mat_khau_quan_tri_manh"
ADMIN_DISPLAY_NAME="hđnd.eakar"
DEFAULT_DELEGATE_PASSWORD="mat_khau_dai_bieu"
DEMO_DELEGATE_PASSWORD="mat_khau_demo"
```

Nếu dùng `GOOGLE_SERVICE_ACCOUNT_BASE64`, để trống `GOOGLE_SERVICE_ACCOUNT_JSON`.

## 5. Deploy lên Netlify

1. Đẩy source code lên GitHub/GitLab.
2. Trong Netlify, chọn Add new site -> Import an existing project.
3. Chọn repository.
4. Build settings:
   - Build command: `npm run build`
   - Publish directory: `dist`
   - Functions directory: `netlify/functions`
5. Deploy.

File `netlify.toml` đã cấu hình sẵn:

- redirect `/api/*` về Netlify Function.
- redirect SPA route về `index.html`.
- Node 22 và tăng heap build.

## 6. Kiểm tra sau deploy

Mở các URL sau:

```text
https://ten-site.netlify.app/api/health
https://ten-site.netlify.app/api/drive/status
https://ten-site.netlify.app/api/meetings
```

Kỳ vọng:

- `/api/health` trả `status: ok`.
- `/api/drive/status` trả `configured: true`.
- `/api/meetings` trả danh sách kỳ họp hoặc mảng rỗng, không lỗi.

Sau đó kiểm thử nghiệp vụ:

- Đăng nhập admin.
- Tạo kỳ họp mới.
- Vào Tài liệu họp -> Chọn folder Drive -> Đồng bộ Drive.
- Mở tài khoản đại biểu/khách mời, kiểm tra xem/tải/yêu thích/đọc tài liệu.
- Kiểm tra điểm danh, biểu quyết, thảo luận và màn hình trình chiếu.

## 7. Checklist trước khi dùng chính thức

- Đổi mật khẩu admin và mật khẩu mặc định đại biểu/khách mời.
- Chạy `npm run lint`.
- Chạy `npm run build`.
- Xác nhận Supabase đã lưu được kỳ họp sau khi refresh.
- Xác nhận Drive upload/sync hoạt động bằng service account.
- Tạo ít nhất một tài khoản đại biểu và một tài khoản khách mời để kiểm thử quyền.
- Chạy thử màn hình trình chiếu trên TV/màn hình 16:9.
- Sao lưu định kỳ dữ liệu Supabase và folder Drive.

## 8. Hướng hoàn thiện tiếp theo

Các việc nên làm sau khi hệ thống chạy ổn:

- Tách tài khoản người dùng thành bảng riêng thay vì lưu trong JSON của kỳ họp.
- Thêm phân quyền chi tiết theo từng kỳ họp.
- Thêm nhật ký thao tác admin.
- Thêm xác thực đổi mật khẩu lần đầu cho đại biểu/khách mời.
- Thêm cơ chế backup/export dữ liệu kỳ họp.
- Thêm màn hình trạng thái hệ thống để admin tự kiểm tra Supabase và Drive.
