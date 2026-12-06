# Migrasi Report Pengiriman ke Cloudflare Pages

## Yang dipertahankan
- Frontend HTML/CSS/JavaScript asli.
- Kontrak frontend `POST /api/proxy` (src/js/api.js tidak diubah).
- Backend Google Apps Script dan payload `action`, `payload`, `token`, `_ts`.
- Google Sheets, Google Drive, dan proses Apps Script yang sudah berjalan.
- PWA manifest dan service worker; cache key diperbarui untuk memaksa shell versi baru.

## Yang diganti
- `api/proxy.js` (Vercel Node Function) dikonversi menjadi `functions/api/proxy.js` (Cloudflare Pages Function).
- `vercel.json` dihapus dari paket Cloudflare.
- `manifest.webmanifest` dan `sw.js` disalin ke root agar URL `/manifest.webmanifest` dan `/sw.js` tetap valid di Pages.

## Deploy
1. Buat akun Cloudflare dan buka Workers & Pages > Create > Pages > Connect to Git.
2. Push isi folder project ini ke repository GitHub baru atau branch migrasi.
3. Framework preset: None.
4. Build command: kosongkan (tidak ada proses build).
5. Build output directory: `/` (root project). Jika dashboard menolak `/`, gunakan `.` sesuai konfigurasi Wrangler.
6. Pastikan folder `functions/api/proxy.js` ikut ter-commit. Pages Functions perlu deployment melalui Git integration atau Wrangler; jangan hanya drag-and-drop file statis.
7. Di Pages project > Settings > Variables and Secrets, tambahkan:
   - `CALLSHEET_GAS_URL` = URL Web App Google Apps Script yang sekarang dipakai Vercel.
   - `CALLSHEET_API_TOKEN` = token API yang sama dengan secret Vercel dan Script Properties Apps Script. Tandai sebagai Secret.
8. Deploy ulang setelah menambahkan variables/secrets.

## Tes wajib sebelum APK
Buka `https://NAMA-PROJECT.pages.dev/api/proxy` dengan browser biasa. GET akan menjawab HTTP 405; itu normal.
Tes POST dari console / Postman:
```json
{"action":"bootstrap","payload":{},"_ts":1730000000000}
```
Harus mengembalikan JSON bootstrap dari Apps Script, bukan 404/500. Jangan bagikan token di chat atau memasukkannya ke file JavaScript.

Setelah bootstrap lolos, tes dari frontend:
- Login/akses awal dan bootstrap master data.
- Submit satu transaksi uji yang disetujui.
- Upload foto odometer dan bukti biaya.
- Cek status/job dan PDF/callsheet jika fitur tersebut dipakai.
- Tes halaman Summary, filter tanggal/periode/area, refresh, dan mode offline/cache.

## APK Android
APK lama tetap mengarah ke domain `*.vercel.app`; ia tidak otomatis berpindah ke `*.pages.dev`.
Untuk migrasi permanen, build APK baru dengan URL WebView `https://NAMA-PROJECT.pages.dev/`.
Jangan menonaktifkan atau menghapus project Vercel sampai APK baru terpasang dan semua tes produksi berhasil.

## Catatan
- Backend Apps Script tidak diubah.
- Jangan commit token, `.env`, atau secret apa pun ke GitHub.
- Batas Free Plan Cloudflare berlaku; pantau Workers request/day dan CPU.
