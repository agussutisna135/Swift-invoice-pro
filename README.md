# Swift Invoice Pro

Platform SaaS pembuat invoice profesional berskala internasional untuk freelancer, agensi, dan bisnis kecil.

## Fitur Utama
- **5 jenis dokumen:** Invoice, Tax Invoice, Proforma Invoice, Receipt (Kuitansi), dan Estimate / Quotation.
- **25 template invoice:** 5 template Gratis asli (`style.css` / `premium-design.css` tetap terjaga) + 20 template Premium dengan tata letak unik (`premium-layout-refinement.css`).
- **Global:** 11 bahasa antarmuka (termasuk RTL Arab) dan 28 format mata uang.
- **Penomoran otomatis berurutan:** `INV-0001`, `INV-0002`, dengan prefix kustom di profil akun.
- **Logo & tanda tangan digital:** kompresi & validasi gambar logo otomatis (PNG/JPG/WebP/GIF, maks. 2 MB), plus kanvas tanda tangan.
- **Perhitungan otomatis:** subtotal, diskon persen/nominal, pajak/PPN, dan total akhir.
- **Ekspor PDF A4 1:1 & cetak** tanpa watermark.
- **Akun & cloud sync:** registrasi email, login/logout, lupa/reset password (via SMTP), dashboard pribadi (`dashboard.html`), status invoice (`Draft`/`Sent`/`Paid`/`Overdue`), dan ekspor CSV.
- **Sistem Premium & PayPal:** paket Free (`Rp0`), Pro Monthly (`Rp49.000/bulan`), Pro Yearly (`Rp399.000/tahun`) dengan dukungan PayPal Sandbox & Live, verifikasi tanda tangan webhook resmi, pencegahan langganan ganda, dan halaman status pembayaran (`payment-status.html`).
- **Google AdSense resmi:** hanya tampil untuk pengguna Gratis, dilengkapi banner persetujuan cookie dan `/ads.txt` dinamis.
- **Admin Panel (`admin.html`):** dilindungi RBAC dengan klaim admin pertama sekali pakai untuk mengelola pengguna (suspend/aktifkan), transaksi & sinkron PayPal, paket, visibilitas 20 template Premium, AdSense, pengumuman, pesan kontak, log audit, dan backup JSON.
- **SEO & Pemasaran:** `features.html`, `pricing.html`, `guides.html`, `about.html`, `contact.html`, `privacy.html`, `terms.html`, Open Graph, Twitter Card, Schema.org JSON-LD, plus `/sitemap.xml` dan `/robots.txt` dinamis.

## Menjalankan Secara Lokal (Node.js 22+)
```bash
cp .env.example .env
npm install
npm start
```
Buka `http://localhost:3000`. Database SQLite dibuat otomatis di `./data/swift-invoice.db` (gunakan Node.js 22+ karena memakai `node:sqlite`).

## Pengaturan Admin Pertama
1. Salin `.env.example` menjadi `.env`, lalu atur `ADMIN_EMAIL` ke alamat email administrator yang benar. Jangan biarkan kosong.
2. Jalankan aplikasi dan buka `/admin.html`.
3. Jika belum ada admin, isi formulir **Klaim Akun Admin Pertama** (password min. 10 karakter; email harus sama persis dengan `ADMIN_EMAIL`). Klaim pertama ditutup setelah akun admin berhasil dibuat.

## Panduan Konfigurasi & Deploy
Lihat `DEPLOYMENT.md` untuk konfigurasi PayPal Sandbox/Live, Google AdSense, SMTP, VPS/Docker/Cloud Run, maupun opsi Cloudflare Workers + D1 (`worker.js` + `schema.sql`).
