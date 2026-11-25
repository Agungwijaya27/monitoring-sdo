# Panduan Memasang Code.gs Versi Baru

Waktu: sekitar 10 menit. URL aplikasi **tidak berubah**, jadi tidak perlu mengubah apa pun di web.

## Yang berubah setelah dipasang

- Dua orang yang menyimpan di detik yang sama tidak lagi saling menimpa (server mengunci setiap penyimpanan).
- Server hanya mengubah baris project yang diedit, bukan menulis ulang seluruh sheet.
- Semua sel disimpan sebagai teks, jadi `100%` tidak lagi berubah menjadi `1` dan `12/26` tidak berubah menjadi tanggal.
- Tab browser versi lama yang masih terbuka akan ditolak server dengan pesan "Versi web lama terdeteksi", bukan diam-diam menimpa data.

## Langkah-langkah

### 1. Cadangkan dulu (wajib)

1. Buka Google Sheets SDO, lalu **File → Make a copy** (salinan sheet).
2. Buka **Extensions → Apps Script**. Di `Code.gs`, tekan Ctrl+A, Ctrl+C, lalu tempel ke Notepad dan simpan sebagai `Code-lama.gs`.

### 2. Tempel kode baru

1. Di editor Apps Script, hapus seluruh isi `Code.gs`.
2. Buka file `apps-script/Code.gs` dari repo ini, salin seluruh isinya, lalu tempel ke editor.
3. Klik ikon **Save** (disket).
4. Jika data project ada di tab selain tab pertama, isi `SHEET_NAME` di baris atas dengan nama tab itu. Jika tidak, biarkan kosong.

### 3. Periksa struktur sheet (jangan dilewati)

1. Di menu pilihan fungsi (di sebelah tombol Debug), pilih **cekStruktur**, lalu klik **Run**.
2. Izinkan akses jika diminta (pilih akun Anda, lalu Advanced, lalu Allow).
3. Buka **Execution log** dan baca hasilnya:
   - `Kolom id: ada` berarti aman, lanjut ke langkah 4.
   - `!! KOLOM 'id' TIDAK ADA - JANGAN DEPLOY DULU` berarti **berhenti di sini**. Kirim isi `Code-lama.gs` dan hasil log ini ke pengembang. Kode lama kemungkinan menyimpan data dengan cara lain, dan perlu dibuatkan migrasi.
   - Baris "Kolom yang akan ditambahkan otomatis" adalah wajar: kolom yang belum ada akan ditambah di sebelah kanan.

### 4. Deploy sebagai versi baru (bukan deployment baru)

1. Klik **Deploy → Manage deployments**.
2. Pada deployment yang sudah ada, klik ikon **pensil (Edit)**.
3. Pada **Version**, pilih **New version**, lalu klik **Deploy**.
4. Pastikan pengaturan tetap: *Execute as: Me* dan *Who has access: Anyone*.

> Jangan pilih **New deployment**. Itu menghasilkan URL baru dan web akan berhenti terhubung.

### 5. Pastikan sudah aktif

1. Buka URL aplikasi script (`.../exec`) di browser. Di awal teks JSON harus ada `"version":2`.
2. Buka dashboard di https://monitoring-sdo.vercel.app/ lalu tekan **Ctrl+F5**. Lencana harus hijau ("Tersinkron dengan Google Sheets").
3. Uji sekali: klik **Tambah Project**, isi nama "UJI", simpan, lalu buka project itu dan hapus.

### 6. Beri tahu tim

Minta semua orang menekan **Ctrl+F5** pada dashboard. Tab yang masih memakai versi lama akan menampilkan pesan error saat menyimpan, dan itu berarti server melindungi data.

## Jika ada masalah (kembali ke versi lama)

1. **Deploy → Manage deployments → pensil (Edit)**.
2. Pada **Version**, pilih versi sebelumnya (angka lebih kecil), lalu **Deploy**.
3. Web tetap berjalan: web sudah bisa bekerja dengan Apps Script versi lama maupun baru.

Jika data di sheet berubah tidak semestinya, pulihkan dari salinan sheet di langkah 1.
