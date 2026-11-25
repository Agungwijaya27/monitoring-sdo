# Monitoring SDO

Dashboard monitoring progress project SDO Services Team. Data disimpan di Google Sheets lewat Google Apps Script.

- Aplikasi: https://monitoring-sdo.vercel.app/
- Rencana pengembangan: lihat `BRD-Monitoring-SDO.md` (di luar repo ini)

## Struktur

```
index.html          Kerangka halaman (markup saja)
css/app.css         Gaya khusus (grid timeline, penanda kolom berubah)
js/
  main.js           Titik masuk: menyambungkan event dan memulai sinkronisasi
  config.js         URL Apps Script, kunci penyimpanan lokal, definisi kolom dan bar
  state.js          State bersama (daftar project, antrean tulis, state form)
  util.js           Fungsi bantu murni (bulan MM/YY, escape HTML, skor, dsb.)
  api.js            Baca/tulis ke Apps Script, antrean penulisan, mode kompatibilitas v1
  render.js         Menggambar dashboard timeline
  modal.js          Form edit/tambah: kolom berubah, validasi, cek bentrok, simpan, hapus
  ui.js             Lencana status dan toast
  export.js         Ekspor JPG
apps-script/
  Code.gs           Backend Apps Script versi 2 (kunci tulis, simpan per kolom)
  PANDUAN-PASANG.md Langkah memasang Code.gs
```

Aplikasi memakai ES modules tanpa proses build. Tailwind dan html2canvas dimuat dari CDN.

## Menjalankan di komputer

Modul JavaScript tidak bisa dibuka lewat `file://`; jalankan server statis:

```
python -m http.server 8765
```

lalu buka http://127.0.0.1:8765/ . Aplikasi lokal tetap membaca dan menulis ke Google Sheets yang sama dengan versi live, jadi gunakan data uji bila mencoba menyimpan.

## Menambah modul baru

Satu modul = satu halaman/fitur (misalnya Kendala Laptop). Pola yang disarankan:

1. Buat `js/modules/<nama>/` berisi `config.js` (kolom), `render.js` (daftar), dan `form.js` (form).
2. Pakai ulang `util.js`, `ui.js`, dan pola antrean tulis di `api.js` (kirim hanya kolom yang berubah).
3. Daftarkan di `main.js`. Menu navigasi antar modul dibuat saat modul kedua ditambahkan.
