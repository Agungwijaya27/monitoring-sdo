# Panduan Memasang Backend Versi 3 (dengan Login)

Versi 3 mengunci semua data di balik login akun dan peran. Membuka alamat `/exec` di browser hanya menampilkan status, tanpa data.

**File yang dipasang di proyek Apps Script:** `Code.gs` dan `Auth.gs` (keduanya di folder ini). `Billing.gs` menyusul nanti, belum perlu.

## Yang berubah dibanding versi sebelumnya

- **Wajib login.** Membaca maupun menulis butuh akun. Tanpa akun, data tidak bisa diambil walaupun alamat `/exec` diketahui.
- **Tiga peran:** `viewer` (hanya melihat), `editor` (melihat dan mengubah/menambah project), `admin` (semua, termasuk hapus project dan kelola akun).
- **Nama pengubah dicatat server** dari akun yang login, bukan diketik. Kolom "Nama Anda" di form dihapus.
- **Akun disimpan aman:** kata sandi tidak disimpan, hanya hash berulang dengan salt acak per akun, di Script Properties (tidak terlihat oleh pengguna spreadsheet).
- **Pengaman:** 5 kali salah kata sandi mengunci akun itu 15 menit; sesi berlaku 6 jam dan diperpanjang selama dipakai; mengganti kata sandi, mereset, menonaktifkan, atau mengubah peran langsung mematikan sesi lama akun itu.
- Penyimpanan tetap dikunci, per kolom, dan semua sel berupa teks (skor `100%` tidak berubah jadi `1`).

## Memasang (backend yang sudah berjalan di spreadsheet "All Data")

> **Urutan penting:** pasang dan deploy backend versi 3 **sebelum** versi web yang baru dipublikasikan (di-push). Web versi baru tidak bisa bicara dengan backend lama, dan sebaliknya.

### 1. Tempel kode
1. Buka spreadsheet → **Extensions → Apps Script**.
2. Di `Code.gs`: Ctrl+A, Delete, lalu tempel isi `apps-script/Code.gs` dari repo. Pastikan baris `const SHEET_NAME = "Dashboard Project";` terisi.
3. Klik tanda **+** di sebelah "Files" → **Script**, beri nama **`Auth`**, lalu tempel isi `apps-script/Auth.gs`.
4. Klik **Save**.

### 2. Periksa struktur
Pilih fungsi **`cekStruktur`** → **Run**. Di Execution log harus tertulis `Kolom id: ada` (data project yang sudah ada tidak berubah).

### 3. Buat akun admin pertama
1. Pilih fungsi **`buatAdminPertama`** → **Run**.
2. Buka **Execution log**. Akan tertulis email admin (akun Google pemilik skrip) dan **kata sandi sementara**. Catat. Log ini hanya terlihat oleh yang membuka editor.
3. Kata sandi sementara **wajib diganti** saat masuk pertama kali.

### 4. Deploy sebagai versi baru (URL tetap sama)
**Deploy → Manage deployments → ikon pensil (Edit) pada deployment yang ada → Version: New version → Deploy.**
Pengaturan tetap: *Execute as: Me*, *Who has access: Anyone* (akses data dikunci oleh login, bukan oleh pengaturan ini). Jangan pilih *New deployment*, karena itu membuat URL baru.

### 5. Pastikan aktif
Buka alamat `/exec` di browser. Hasilnya harus persis berbentuk:
`{"status":"ok","version":3,"auth":"required"}` — **tanpa daftar project**.

### 6. Coba di komputer sebelum live
1. Jalankan `node tools/dev-server.js`.
2. Buka `http://127.0.0.1:8765/?live=1&api=<URL-/exec-Anda>`. Spanduk merah menandakan data sungguhan.
3. Masuk dengan email admin dan kata sandi sementara → ganti kata sandi → data tampil.
4. Buka **👥 Pengguna** → buat akun untuk anggota tim (lihat bagian berikut).

### 7. Beralih ke tim
1. Di `js/config.js`, pastikan `LIVE_APPS_SCRIPT_URL` berisi URL `/exec` yang baru (versi 3).
2. Commit dan push. Vercel memasang versi baru dalam kurang dari satu menit.
3. Minta semua orang menekan **Ctrl+F5**, lalu masuk dengan akun masing-masing.

### 8. Tutup backend lama yang masih terbuka
Backend lama (sebelum login) masih menyajikan data tanpa login. Setelah versi baru stabil beberapa hari, buka proyek Apps Script yang lama: **Deploy → Manage deployments → Archive**. Setelah itu URL lama berhenti menyajikan data. Sheet lamanya tidak dihapus dan tetap menjadi cadangan.

## Papan kanban aktivitas PM

Menu **Aktivitas PM** di sidebar membuka papan kanban (kolom Rencana, Dikerjakan, Menunggu, Selesai). Datanya disimpan di tab baru **`Aktivitas PM`** di spreadsheet yang sama. Tab itu **dibuat otomatis** saat kartu pertama disimpan, jadi tidak ada yang perlu disiapkan; cukup tempel `Code.gs` dan `Auth.gs` terbaru dan deploy versi baru.

- **viewer** hanya melihat; **editor** membuat, mengubah, dan memindahkan kartu; menghapus hanya kartu buatannya sendiri; **admin** boleh menghapus kartu siapa pun.
- PIC (penanggung jawab) dipilih dari akun aktif. Nama pembuat dan pengubah diisi server.
- Jangan mengubah baris header atau kolom `id` di tab itu secara manual.

## Mengelola akun (admin)

Buka dashboard → **👥 Pengguna**.

- **Tambah:** isi email, nama, dan peran → **Tambah**. Kata sandi sementara tampil **sekali**; salin dan berikan ke yang bersangkutan lewat saluran yang aman. Orang itu wajib menggantinya saat masuk.
- **Ubah peran / Nonaktifkan:** langsung mematikan sesi aktif akun itu.
- **Reset sandi:** membuat kata sandi sementara baru dan mengeluarkan akun itu.
- Anda tidak bisa mengubah peran atau menonaktifkan akun Anda sendiri, dan harus selalu ada minimal satu admin aktif.

## Jika ada masalah

| Masalah | Penyelesaian |
| --- | --- |
| Semua admin lupa kata sandi | Di editor Apps Script jalankan **`resetKataSandiPemilik`**; kata sandi sementara baru ada di Execution log. |
| "Terlalu banyak percobaan gagal" | Tunggu 15 menit, atau admin mereset kata sandinya. |
| "Sesi berakhir" | Normal setelah 6 jam tanpa aktivitas atau setelah kata sandi diganti. Masuk lagi. |
| Web menampilkan galat setelah di-push | Backend belum dideploy versi 3. Selesaikan langkah 4 dan 5, atau kembalikan commit web. |

## Kembali ke versi sebelumnya

- **Web:** `git revert` commit yang mengubah web, lalu push. Web lama bekerja dengan backend lama selama backend lama belum di-archive (langkah 8).
- **Backend:** Deploy → Manage deployments → pensil → pilih versi sebelumnya → Deploy. Akun yang sudah dibuat tetap tersimpan.

## Catatan keamanan

- Hash berulang (2000 putaran HMAC-SHA256) bukan sekuat bcrypt atau Argon2, karena tidak tersedia di Apps Script. Pengaman lain (kunci percobaan, salt, sesi pendek, kebijakan kata sandi) mengimbanginya untuk skala tim ini. Untuk keamanan lebih tinggi, login ini bisa diganti login Google tanpa mengubah sistem peran.
- URL `/exec` ada di repo yang publik. Itu aman karena semua data dikunci login, tetapi siapa pun masih bisa mencoba masuk; itu sebabnya ada penguncian setelah 5 kali gagal.
- Jangan berbagi akun. Setiap orang sebaiknya punya akun sendiri supaya riwayat pengubah akurat.
