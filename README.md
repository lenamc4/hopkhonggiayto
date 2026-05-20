# Họp Không Giấy Tờ HĐND Xã Ea Kar

Prototype hệ thống họp không giấy tờ cho Hội đồng nhân dân và Ủy ban nhân dân xã Ea Kar.

## Chạy local

```bash
npm install
npm run dev
```

Mặc định app chạy tại:

```text
http://localhost:3000
```

Nếu port 3000 đang bận:

```bash
PORT=3100 npm run dev
```

## Kiểm tra trước khi deploy

```bash
npm run lint
npm run build
```

## Triển khai

Xem hướng dẫn đầy đủ tại [DEPLOYMENT.md](./DEPLOYMENT.md).

Khuyến nghị vận hành:

- Netlify cho giao diện và API serverless.
- Supabase cho dữ liệu bền vững.
- Google Drive service account cho upload/đồng bộ tài liệu.

## API kiểm tra nhanh

```text
/api/health
/api/drive/status
/api/meetings
```
