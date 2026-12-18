# Deployment Swift Invoice Pro ke Render (Node.js + SQLite persisten)

## Mengapa GitHub Pages menampilkan 404
`agussutisna135.github.io` adalah root domain GitHub Pages. Repository ini bernama `Swift-invoice-pro`, sehingga alamat Pages project (jika Pages diaktifkan dan memiliki artefak statis) bukan root tersebut. Namun aplikasi penuh ini menggunakan Express + `node:sqlite`; GitHub Pages tidak menjalankan backend Node.js. Karena itu gunakan layanan Node.js, bukan GitHub Pages, untuk versi SaaS penuh.

## Persiapan repository
1. Commit seluruh isi folder proyek ini ke repository GitHub `agussutisna135/Swift-invoice-pro`.
2. Pastikan `.env`, `data/`, dan file database tidak ikut di-commit. `.gitignore` sudah disediakan.
3. Jangan hapus atau mengganti file HTML/JS/CSS yang ada. Konfigurasi deployment ini bersifat tambahan.

## Deploy
1. Buat akun/login Render dan pilih **New → Blueprint**.
2. Hubungkan repository `agussutisna135/Swift-invoice-pro` dan pilih branch utama.
3. Render membaca `render.yaml`; periksa service `swift-invoice-pro` dan persistent disk `/var/data`.
4. Isi `APP_URL` dengan URL HTTPS service Render setelah dibuat, misalnya `https://nama-service.onrender.com`.
5. Isi `ADMIN_EMAIL`. Rahasia PayPal/SMTP boleh dikosongkan untuk uji awal aplikasi; pembayaran belum aktif sampai seluruh kredensial dan Plan ID Sandbox benar.
6. Deploy, lalu buka `https://URL-SERVICE/api/health`. Respons sehat harus menunjukkan status OK.
7. Buka `https://URL-SERVICE/` dan `https://URL-SERVICE/admin.html`. Klaim admin pertama dengan password kuat minimal 10 karakter.

## PayPal
- Mulai dengan Sandbox. Isi Client ID, Secret, Webhook ID, Monthly Plan ID, dan Yearly Plan ID Sandbox.
- Atur webhook URL menjadi `https://URL-SERVICE/api/webhook` dan pilih event yang tercantum di `DEPLOYMENT.md`.
- Uji pembelian, aktivasi, pembatalan, dan webhook menggunakan akun Sandbox.
- Jangan pindah ke Live sebelum semua pengujian berhasil. Saat pindah, ganti `PAYPAL_MODE=live`, `PAYPAL_API_BASE=https://api-m.paypal.com`, serta semua ID/kredensial ke pasangan Live.

## Catatan penting
- Persistent disk dipakai untuk SQLite agar data tidak hilang saat restart/deploy.
- Jangan pernah memasukkan PayPal Client Secret ke file frontend atau repository.
- Template asli tidak disentuh: 25 template (5 Free + 20 Premium) tetap berada di `index.html` dan `app.js`.
- Deployment masih memerlukan tindakan pemilik akun GitHub dan Render. File konfigurasi ini menyiapkan jalur deploy, tetapi tidak dapat menerbitkan aplikasi tanpa otorisasi akun tersebut.
