# Mengaktifkan Rekap Tim Project di web online

Menu tim sekarang tersedia pada web online. Data anggota dibaca sesudah login dari tab `Tim Project`; pilihan project juga membaca `Daftar Project`. Keduanya sudah terisi di Spreadsheet tujuan. Data billing tetap berasal dari tab pertama (`ProjectData`).

Push GitHub memperbarui kode web di Vercel jika integrasi deployment aktif. Kode Apps Script harus diperbarui tersendiri agar web dapat membaca data tim.

## 1. Perbarui dua file Apps Script

1. Buka Spreadsheet tujuan lalu pilih **Ekstensi → Apps Script**.
2. Buka file **Code.gs** di folder `apps-script` repository ini. Salin seluruh isinya. Di editor Google, buka **Kode.gs / Code.gs**, pilih semua isi lama lalu tempel kode baru.
3. Salin seluruh isi **Auth.gs** dari folder yang sama. Di editor Google buka file **Auth.gs**, pilih semua isi lama lalu tempel kode baru.
4. Klik **Simpan**. Tidak perlu menjalankan pembuatan admin atau reset sandi; akun dan sandi yang ada tetap tersimpan di Script Properties.

Gunakan `const SHEET_NAME = "";` jika `ProjectData` adalah tab pertama, seperti Spreadsheet saat ini. Jika urutan tab billing berbeda, isi nama tab billing secara eksplisit. Jangan mengganti URL backend di `js/config.js`.

## 2. Perbarui deployment yang sudah ada

Klik **Terapkan / Deploy → Kelola deployment / Manage deployments → ikon pensil → Versi baru / New version → Terapkan / Deploy**. Pilih deployment yang URL-nya sudah dipakai aplikasi agar URL tetap sama.

## 3. Cek web

Setelah push web terbaru berhasil, buka aplikasi, tekan **Ctrl+F5**, lalu masuk. Pilih **Rekap Tim Project**. Data awal berisi 139 anggota/penempatan. Coba cari nama, pilih project, dan buka detail anggota. Dashboard juga membaca jadwal onboarding dari sumber yang sama.

Saat online, tambah atau ubah data langsung pada tab `Tim Project`. Kolom `joined` adalah tanggal join SDO; `start` adalah tanggal join project/onboarding. Gunakan teks tanggal `YYYY-MM-DD` atau tanggal Sheets dengan tampilan `DD/MM/YYYY`. Biarkan kosong jika belum diketahui. Tanggal kosong dari data impor tidak otomatis berarti orang tersebut belum onboarding.

Sinkronisasi berjalan setiap 20 detik saat halaman tim/dashboard dibuka dan tab browser terlihat. Tombol refresh juga memuat ulang data tim. Pencarian tidak direset oleh sinkronisasi berkala.

## Jika belum muncul data

- Menu ada tetapi muncul pesan untuk memasang Apps Script terbaru: pastikan **Code.gs dan Auth.gs** sudah diperbarui, disimpan, dan deployment menggunakan **versi baru**.
- Pesan tab tidak tersedia: pastikan proyek Apps Script yang dibuka terhubung ke Spreadsheet tujuan dan tab bernama tepat `Tim Project`.
- Menu belum terlihat: pastikan push terbaru telah terpasang di Vercel, lalu tekan **Ctrl+F5**.

Kunjungan & Pertemuan masih memakai pratinjau lokal; pembaruan ini khusus Rekap Tim Project dan ringkasan onboarding.
