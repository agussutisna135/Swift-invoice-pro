# Swift Invoice Pro — Panduan Deployment & Konfigurasi

## 1. Opsi Hosting Utama: Node.js / Express + SQLite (VPS / Cloud Run / AI Studio)
Menyediakan seluruh fitur SaaS (akun, invoice cloud, dashboard, admin panel, PayPal, kontak, SEO dinamis).

1. Pastikan menggunakan **Node.js 22.5+** (untuk modul bawaan `node:sqlite`).
2. Salin `.env.example` menjadi `.env` dan isi variabel yang diperlukan, terutama `ADMIN_EMAIL` dengan email administrator yang benar (wajib sebelum klaim admin pertama). Jangan pernah commit `.env` ke Git.
3. Jalankan:
   ```bash
   npm install --omit=dev
   npm start
   ```
4. **Penyimpanan permanen:** arahkan `DATA_DIR` ke disk/volume permanen (mis. `/var/data/swift-invoice` di VPS atau Persistent Volume) agar `swift-invoice.db` tidak terhapus saat container restart. Pada container Cloud Run tanpa volume persisten, gunakan disk persisten atau VPS.
5. Pastikan `config.js` berisi `window.SWIFT_INVOICE_API = "";` (same-origin).
6. Buka `/admin.html` untuk mengklaim akun admin pertama (password min. 10 karakter dan email wajib sama dengan `ADMIN_EMAIL`). Jika `ADMIN_EMAIL` belum dikonfigurasi, endpoint klaim admin akan menolak permintaan.

## 2. Konfigurasi PayPal (Sandbox & Live)
1. Masuk ke [PayPal Developer Dashboard](https://developer.paypal.com/).
2. Buat Product **Swift Invoice Pro Premium** dan 2 recurring Plan (bulanan & tahunan) di **Sandbox** terlebih dahulu.
   - **Catatan mata uang:** PayPal menagih dalam mata uang yang didukung oleh Plan ID (misalnya `USD` atau `SGD`), bukan `IDR` secara langsung untuk mayoritas akun PayPal. Harga referensi pada antarmuka tetap ditampilkan sebagai `Rp49.000/bulan` dan `Rp399.000/tahun`, sementara nominal & mata uang tagihan aktual dari PayPal disimpan di kolom `billed_amount` / `billed_currency` dan ditampilkan di Dashboard & Admin.
3. Isi variabel environment:
   - `PAYPAL_MODE=sandbox` (`live` untuk produksi)
   - `PAYPAL_API_BASE=https://api-m.sandbox.paypal.com` (`https://api-m.paypal.com` untuk produksi)
   - `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`
   - `PAYPAL_MONTHLY_PLAN_ID`, `PAYPAL_YEARLY_PLAN_ID`
4. Buat Webhook di PayPal Developer Dashboard menuju `https://DOMAIN-ANDA/api/webhook` dengan event:
   - `BILLING.SUBSCRIPTION.ACTIVATED`
   - `BILLING.SUBSCRIPTION.CANCELLED`
   - `BILLING.SUBSCRIPTION.SUSPENDED`
   - `BILLING.SUBSCRIPTION.EXPIRED`
   - `BILLING.SUBSCRIPTION.PAYMENT.FAILED`
   - `PAYMENT.SALE.COMPLETED`
   - `PAYMENT.CAPTURE.COMPLETED`
   - `PAYMENT.SALE.DENIED`
   - `PAYMENT.SALE.REFUNDED`
   - `PAYMENT.SALE.REVERSED`
5. Salin **Webhook ID** ke `PAYPAL_WEBHOOK_ID`.
6. Lakukan uji coba penuh dengan akun Sandbox Buyer & Business sebelum beralih ke `live`.

## 3. Google AdSense
1. Setelah situs disetujui oleh Google AdSense, buka `/admin.html` → tab **Iklan** (atau isi `ADSENSE_CLIENT_ID`, `ADSENSE_SLOT_TOP`, `ADSENSE_SLOT_BOTTOM` di `.env`).
2. Masukkan Publisher ID (`ca-pub-XXXXXXXXXXXXXXXX`) dan Slot ID numerik.
3. Endpoint `/ads.txt` otomatis mengeluarkan baris `google.com, pub-..., DIRECT, f08c47fec0942fa0`.
4. Iklan hanya dimuat untuk pengguna Gratis setelah menyetujui banner cookie (bila opsi persetujuan aktif). Pengguna Premium otomatis bebas iklan.

## 4. Email Reset Password (SMTP)
Isi `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, dan `SMTP_FROM` di `.env`. Tanpa SMTP, permintaan lupa password tetap mencatat token terenkripsi dengan aman tanpa mengirim email dan menampilkan pesan status yang jelas.

## 5. Opsi Alternatif: Frontend Statis + Cloudflare Workers & D1
**Batasan penting:** `worker.js` pada repositori ini hanya menyediakan health check, checkout PayPal, webhook, dan pemeriksaan status pembayaran. Worker ini **belum** menyediakan API registrasi/login, reset password, penyimpanan invoice cloud, dashboard akun, atau Admin Panel. Karena itu, mengarahkan seluruh `config.js` ke Worker saja tidak menghasilkan versi SaaS lengkap; fitur-fitur tersebut memerlukan backend Node.js/Express pada opsi utama atau implementasi API tambahan.

Jika hanya ingin menjalankan generator statis dan endpoint pembayaran PayPal:
1. Buat database D1 dan jalankan `schema.sql`.
2. Deploy `worker.js` melalui `wrangler.toml` (binding `DB`), set `FRONTEND_URL`, `PAYPAL_MODE`, `PAYPAL_MONTHLY_PLAN_ID`, `PAYPAL_YEARLY_PLAN_ID`.
3. Set secret via `wrangler secret put PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`.
4. Isi `window.SWIFT_INVOICE_API` di `config.js` dengan URL Worker Anda hanya jika halaman yang digunakan memang hanya memanggil endpoint pembayaran Worker.

## 6. Variabel Environment & Keamanan
- Jangan menyimpan kredensial atau `.env` di repositori publik.
- Server memblokir akses HTTP ke `/server.js`, `/db.js`, `/worker.js`, `/data/`, `*.db`, `*.sql`, `*.zip`, dan dotfile.
- Password di-hash dengan `scrypt` + salt acak; sesi disimpan sebagai hash SHA-256 dalam cookie `HttpOnly`.
