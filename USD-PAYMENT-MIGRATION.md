# Perubahan mata uang langganan

- Harga default Free: $0.00
- Pro Monthly: $2.66/bulan
- Pro Yearly: $21.67/tahun
- Catatan langganan baru disimpan sebagai USD.
- Server memeriksa mata uang pada PayPal Plan ID sebelum membuat checkout. Jika Plan ID masih IDR/selain USD, checkout ditolak agar pelanggan tidak salah ditagih.

## Wajib dilakukan sebelum pembayaran live
1. Buat dua PayPal Subscription Plans baru dengan fixed price USD: bulanan USD 2.66 dan tahunan USD 21.67.
2. Atur environment variables `PAYPAL_MONTHLY_PLAN_ID` dan `PAYPAL_YEARLY_PLAN_ID` ke Plan ID USD yang baru.
3. Deploy ulang server.
4. Uji checkout di mode Sandbox, pastikan halaman persetujuan PayPal menampilkan USD.
5. Langganan lama tetap tercatat dengan mata uang historisnya; perubahan ini tidak mengubah transaksi yang sudah terjadi.

## Catatan
File ini tidak mengubah mata uang invoice pelanggan; mata uang invoice tetap dapat dipilih terpisah.
