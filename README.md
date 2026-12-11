# PRISMA — PMO Monitoring System

Dashboard monitoring progress project dan aktivitas PM Steradian Data Optima. Data disimpan di Google Sheets lewat Google Apps Script.

- Aplikasi: https://monitoring-sdo.vercel.app/
- Rencana pengembangan: lihat `BRD-Monitoring-SDO.md` (di luar repo ini)

## Struktur

```
index.html          Kerangka halaman (markup saja)
css/app.css         Gaya khusus (grid timeline, penanda kolom berubah)
js/
  main.js           Titik masuk: menyambungkan event dan memulai sinkronisasi
  auth.js           Layar login, sesi, ganti kata sandi, kelola pengguna (admin)
  layout.js         Sidebar dan perpindahan tampilan (dashboard / kanban, lewat #alamat)
  kanban.js         Papan kanban aktivitas PM: kolom, kartu, seret-lepas, filter, form
  config.js         URL Apps Script, kunci penyimpanan lokal, definisi kolom dan bar
  state.js          State bersama (daftar project, antrean tulis, state form)
  util.js           Fungsi bantu murni (bulan MM/YY, escape HTML, skor, dsb.)
  api.js            Panggilan ke Apps Script (semua POST dengan token sesi), antrean penulisan
  render.js         Menggambar dashboard timeline
  modal.js          Form edit/tambah: kolom berubah, validasi, cek bentrok, simpan, hapus
  ui.js             Lencana status dan toast
  export.js         Ekspor JPG
apps-script/
  Code.gs           Backend Apps Script versi 3 (wajib login, kunci tulis, simpan per kolom)
  Auth.gs           Akun, peran, sesi, pembatasan percobaan masuk
  Billing.gs        Pembaca tab Project Billing Tracker (prototipe, belum dipasang)
  PANDUAN-PASANG.md Langkah memasang backend versi 3
tools/
  dev-server.js     Server uji lokal; menjalankan Code.gs + Auth.gs ASLI (data uji tidak ikut git)
  gas-mock.js       Pengganti layanan Google di Node (Spreadsheet, Properties, Cache, ...)
  test-backend.js   Pengujian otomatis backend (116 pemeriksaan: keamanan, peran, kanban)
  seed-backend.js   Memindahkan data project ke backend baru (perlu akun)
  billing-prototype.js / export-billing-xlsx.py   Prototipe pembaca Billing
```

Aplikasi memakai ES modules tanpa proses build. Tailwind dan html2canvas dimuat dari CDN.

## Menjalankan di komputer

Modul JavaScript tidak bisa dibuka lewat `file://`; jalankan server uji (butuh Node.js, tanpa instalasi paket):

```
node tools/dev-server.js
```

lalu buka http://127.0.0.1:8765/ . Server ini menjalankan kode backend yang sama dengan yang dipasang di Google (Code.gs dan Auth.gs) di `/api`, jadi **menyimpan di komputer sendiri tidak mengubah Google Sheets asli**. Data uji dan akun disimpan di `tools/dev-state/` (tidak ikut git); hapus folder itu untuk mengulang dari awal.

Akun uji (hanya di server lokal):

| Email | Kata sandi | Peran |
| --- | --- | --- |
| admin@dev.local | Dev-Admin-2026 | admin |
| editor@dev.local | Dev-Editor-2026 | editor |
| viewer@dev.local | Dev-Viewer-2026 | viewer |

Pengujian otomatis, jalankan dari folder repository:

```powershell
node tools/test-backend.js
node --test tools/test-kanban.js tools/test-preview.js tools/test-theme.js tools/test-project-scope.js tools/test-activity-links.js
node --test tools/test-team-live.js
python -B tools/test_import_local_workbook.py
```

Tes mencakup autentikasi dan peran, pengelompokan Kanban, data tim dan onboarding, Daily Activity, tema, serta impor workbook. Tes UI menggunakan DOM tiruan dan tanggal tetap. Tes impor menggunakan workbook buatan di folder sementara; tidak memerlukan file Excel pribadi, tidak mengubah `tools/dev-state`, dan tidak mengakses Google Sheets. Tes Python memerlukan `openpyxl`. Pemeriksaan visual di browser dilakukan terpisah.

Spanduk di atas halaman menunjukkan mode: biru = data uji lokal, merah = terhubung ke backend asli dari komputer lokal.

Rekap Tim Project tersedia pada web online melalui aksi backend `team_data` (wajib login). Untuk mengaktifkan pembacaan tab tim setelah push, ikuti [panduan pembaruan Apps Script](apps-script/UPDATE-TIM.md). Versi online membaca tab `Tim Project` dan `Daftar Project`; perubahan anggota dilakukan melalui Spreadsheet. Saat lokal, salinan Excel tetap digunakan untuk pratinjau.

| Alamat | Mode |
| --- | --- |
| `http://127.0.0.1:8765/` | Data uji lokal (aman) |
| `http://127.0.0.1:8765/?live=1` | Backend asli (hati-hati: menyimpan mengubah Sheet sungguhan) |
| `http://127.0.0.1:8765/?live=1&api=<URL>` | Backend lain, misalnya backend baru sebelum dialihkan |

## Memindahkan data ke spreadsheet baru

```
SEED_EMAIL=<email> SEED_PASSWORD=<sandi> node tools/seed-backend.js <URL-backend-baru> --dry
SEED_EMAIL=<email> SEED_PASSWORD=<sandi> node tools/seed-backend.js <URL-backend-baru>
```

Langkah memasang backend dan membuat akun ada di `apps-script/PANDUAN-PASANG.md`. Data project yang sudah ada di backend baru tidak perlu dipindahkan lagi bila backend itu cuma di-upgrade ke versi 3.

## Menambah modul baru

Satu modul = satu halaman/fitur (misalnya Kendala Laptop). Pola yang disarankan:

1. Buat `js/modules/<nama>/` berisi `config.js` (kolom), `render.js` (daftar), dan `form.js` (form).
2. Pakai ulang `util.js`, `ui.js`, dan pola antrean tulis di `api.js` (kirim hanya kolom yang berubah).
3. Daftarkan di `main.js`. Menu navigasi antar modul dibuat saat modul kedua ditambahkan.
