# Swift Invoice Pro — Paket lengkap dengan Template Studio bersama

## Isi paket
- Website invoice generator (25 template bawaan tetap dipertahankan).
- `admin.html`: halaman admin untuk login, upload gambar desain, mengatur posisi field, menerbitkan, mengedit posisi/desain, dan menghapus template.
- Template yang diterbitkan disimpan di Cloudflare R2 dan metadata di D1 sehingga tersedia bagi semua pengunjung website.
- Worker tetap menyertakan endpoint langganan Xendit yang sudah ada.

## 1. Upload website ke GitHub Pages
Ekstrak ZIP ini, lalu upload seluruh isi folder ke root repository GitHub Pages. Pastikan `index.html`, `admin.html`, `admin.js`, `admin.css`, `app.js`, `style.css`, dan `config.js` berada di root.

## 2. Siapkan Cloudflare D1
1. Buat atau gunakan database D1 `swift-invoice-premium`.
2. Jalankan seluruh isi `schema.sql` di D1 Console. SQL ini mempertahankan tabel langganan lama dan menambahkan tabel `invoice_templates`.
3. Pastikan Worker memiliki binding D1 bernama `DB`.

## 3. Siapkan Cloudflare R2
1. Buat bucket bernama persis `swift-invoice-templates`.
2. Pada Worker, tambahkan R2 bucket binding dengan variable name `TEMPLATES` dan pilih bucket tersebut.
3. Bucket boleh tetap private: Worker mengirim gambar melalui `/api/templates/{id}/image`. Jangan membuat bucket publik.

## 4. Atur Worker secrets dan variabel
Secrets di Cloudflare Worker → Settings → Variables and Secrets:
- `ADMIN_PASSWORD`: password admin kuat, minimal 16 karakter.
- `SESSION_SECRET`: string acak rahasia panjang (minimal 32 karakter), berbeda dari password admin.
- `XENDIT_SECRET_KEY`: secret lama Xendit (jika fitur langganan dipakai).
- `XENDIT_WEBHOOK_TOKEN`: token webhook lama Xendit (jika fitur langganan dipakai).
Variable biasa:
- `FRONTEND_URL`: origin GitHub Pages persis, tanpa slash di akhir.

JANGAN masukkan password admin atau secret ke `config.js`, HTML, atau GitHub. Jika menggunakan `wrangler secret put`, jalankan untuk setiap secret di atas.

## 5. Deploy Worker dan hubungkan website
1. Deploy `worker.js` ke Cloudflare Worker. Pastikan `wrangler.toml` memakai D1 ID milik Anda (ganti `REPLACE_WITH_D1_DATABASE_ID`) dan binding R2 `TEMPLATES` benar.
2. Edit `config.js` dan isi `window.SWIFT_INVOICE_API` dengan URL Worker, contoh `https://swift-invoice-premium.nama-akun.workers.dev`.
3. Deploy ulang GitHub Pages.
4. Buka `https://alamat-website-anda/admin.html`, login dengan `ADMIN_PASSWORD`. Sesi admin berlaku 8 jam dan disimpan di sessionStorage browser.

## 6. Cara menambahkan desain
1. Siapkan desain invoice sebagai JPG, PNG, atau WebP (maksimum 8 MB). PDF belum dapat diunggah langsung; ekspor/rasterisasi setiap halaman PDF menjadi gambar terlebih dahulu.
2. Sebaiknya gunakan desain latar bersih tanpa contoh teks/data.
3. Isi nama, pilih orientasi, pilih field, lalu klik posisi awal pada gambar. Sesuaikan X/Y, lebar, ukuran huruf, warna, dan alignment.
4. Klik **Terapkan pengaturan field** untuk menyimpan perubahan posisi, lalu **Terbitkan template**.
5. Template baru akan tampil di galeri website setelah halaman dimuat ulang. Semua pengunjung mengambil katalog yang sama dari Worker.

## Field yang tersedia
`fromName`, `fromAddress`, `fromEmail`, `fromPhone`, `clientName`, `clientEmail`, `clientAddress`, `invoiceNo`, `issueDate`, `dueDate`, `reference`, `items`, `subtotal`, `discount`, `tax`, `total`, `notes`, `payment`.

## Catatan penting dan batasan
- Sistem ini mengunggah gambar desain sebagai latar, kemudian menempatkan teks/data faktur pada koordinat yang Anda atur. Ini bukan konversi otomatis PDF ke template; penempatan field tetap perlu disetel manual.
- Untuk desain yang sudah berisi contoh nama, nominal, atau tabel, hapus contoh tersebut dari gambar sebelum upload agar tidak bertumpuk dengan data asli.
- Ukuran gambar dan posisi dipertahankan secara proporsional di preview dan print. Hasil akhir tetap perlu diuji melalui dialog cetak browser (A4, margin none/default sesuai desain, background graphics aktif). Perbedaan printer/browser dapat memengaruhi hasil.
- Galeri custom template mengambil data saat halaman dibuka. Pengguna perlu refresh untuk melihat template yang baru diterbitkan.
- Admin route dilindungi token HMAC yang kedaluwarsa 8 jam. Batasi akses ke URL admin dan jaga rahasia Cloudflare.
- Invoice pengguna tetap tersimpan lokal di browser, tidak diunggah ke server.
- Paket tidak bisa mengaktifkan R2/D1 atau men-deploy Worker atas nama Anda; langkah Cloudflare di atas tetap wajib dilakukan.

## Pengujian sebelum produksi
1. Buka `/api/health` dan pastikan respons `ok:true`.
2. Login di `/admin.html`; uji password salah dan benar.
3. Upload gambar uji, atur beberapa posisi, terbitkan.
4. Buka website melalui browser lain/perangkat lain; template yang sama harus muncul.
5. Isi nama, klien, item, total; periksa preview lalu simpan PDF dengan background graphics aktif.
6. Hapus template uji dari halaman admin.
7. Uji kembali langganan Xendit (jika digunakan) dengan test mode sesuai dokumentasi Xendit.
