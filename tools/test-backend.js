// Pengujian otomatis backend (Code.gs + Auth.gs asli, lewat tools/gas-mock.js). Tidak menyentuh Google.
// Jalankan:  node tools/test-backend.js
const { createRuntime } = require("./gas-mock");

let failed = 0, total = 0;
function ok(cond, msg) { total++; console.log((cond ? "PASS " : "FAIL ") + msg); if (!cond) failed++; }

const HOUR = 3600 * 1000, MIN = 60 * 1000;
const fresh = () => createRuntime({ ownerEmail: "Owner@Steradian.test" });
const call = (rt, token, action, extra = {}) => rt.call({ action, token, ...extra });
const login = (rt, email, password) => rt.call({ action: "login", email, password });
const proj = (id, name) => ({ id, changes: { name, panel: "left", status: "On Track", blueText: "x", blueStart: "01/26", blueEnd: "02/26" }, project: { id } });

function setupAdmin(rt) {
  rt.run("buatAdminPertama");
  const temp = rt.logs.join("\n").match(/Kata sandi sementara: (\S+)/)[1];
  const r = login(rt, "owner@steradian.test", temp);
  const ch = call(rt, r.token, "ganti_password", { current: temp, next: "AdminKuat-2026" });
  return { token: ch.token, temp };
}
function makeUser(rt, adminToken, email, role) {
  const c = call(rt, adminToken, "users_create", { email, nama: email.split("@")[0].toUpperCase(), role });
  const first = login(rt, email, c.tempPassword);
  const ch = call(rt, first.token, "ganti_password", { current: c.tempPassword, next: "KataSandi-Kuat-9" });
  return { token: ch.token, temp: c.tempPassword };
}

// ---------------------------------------------------------------- 1. tanpa login
{
  const rt = fresh();
  const g = rt.get();
  ok(g.status === "ok" && g.auth === "required" && g.projects === undefined, "membuka alamat /exec (GET) tidak menampilkan data");
  for (const a of ["list", "upsert", "delete", "users_list", "me"]) {
    const r = call(rt, "", a, { id: "x" });
    ok(r.status === "error" && r.code === "auth" && !r.projects, `tanpa token: aksi '${a}' ditolak (code=${r.code})`);
  }
  ok(call(rt, "a".repeat(40), "list").code === "auth", "token asal-asalan ditolak");
  ok(call(rt, "", "saveAll", { projects: [] }).code === "invalid", "aksi lama 'saveAll' tidak dikenal lagi");
  ok(rt.call("bukan json {").code === "invalid", "badan permintaan rusak ditangani tanpa membocorkan galat internal");
}

// ---------------------------------------------------------------- 2. akun pertama dan ganti kata sandi wajib
{
  const rt = fresh();
  rt.run("buatAdminPertama");
  const log = rt.logs.join("\n");
  ok(/Email: owner@steradian\.test/.test(log), "admin pertama memakai email pemilik skrip (huruf kecil)");
  const temp = log.match(/Kata sandi sementara: (\S+)/)[1];
  ok(temp.length === 12, "kata sandi sementara acak 12 karakter");
  const again = rt.run("buatAdminPertama");
  ok(/Sudah ada akun/.test(again), "buatAdminPertama tidak bisa dijalankan dua kali");
  const stored = JSON.stringify(rt.props());
  ok(!stored.includes(temp), "kata sandi TIDAK tersimpan di Script Properties (hanya hash)");
  const rec = JSON.parse(rt.props()["u:owner@steradian.test"]);
  ok(/^[0-9a-f]{64}$/.test(rec.hash) && /^[0-9a-f]{32}$/.test(rec.salt) && rec.hash !== temp, "yang tersimpan: hash 64 hex dan salt acak 32 hex");

  const r = login(rt, "OWNER@steradian.test", temp);
  ok(r.status === "ok" && r.mustChange === true && r.user.role === "admin", "login (email tidak peka huruf besar) berhasil, wajib ganti kata sandi");
  ok(call(rt, r.token, "list").code === "mustchange", "sebelum ganti kata sandi, data belum bisa dibaca");
  ok(call(rt, r.token, "me").status === "ok", "tetapi 'me' tetap boleh");
  ok(call(rt, r.token, "ganti_password", { current: "salah", next: "AdminKuat-2026" }).message === "Kata sandi saat ini salah.", "ganti sandi: kata sandi lama salah ditolak");
  for (const [pw, why] of [["pendek1", "terlalu pendek"], ["hurufsajahurufsaja", "tanpa angka"], ["1234567890123", "tanpa huruf"], ["Owner12345678", "memuat nama email"]]) {
    ok(call(rt, r.token, "ganti_password", { current: temp, next: pw }).code === "invalid", `ganti sandi: ditolak (${why})`);
  }
  const ch = call(rt, r.token, "ganti_password", { current: temp, next: "AdminKuat-2026" });
  ok(ch.status === "ok" && ch.mustChange === false && ch.token && ch.token !== r.token, "ganti sandi berhasil dan menghasilkan token baru");
  ok(call(rt, r.token, "list").code === "auth", "token lama langsung tidak berlaku setelah ganti sandi");
  ok(call(rt, ch.token, "list").status === "ok", "token baru bisa membaca data");
  ok(login(rt, "owner@steradian.test", temp).status === "error", "kata sandi sementara tidak berlaku lagi");
}

// ---------------------------------------------------------------- 3. salah sandi, penguncian, tidak membocorkan email
{
  const rt = fresh();
  setupAdmin(rt);
  const wrongUser = login(rt, "tidak.ada@steradian.test", "apa-saja-123");
  const wrongPass = login(rt, "owner@steradian.test", "salah-salah-123");
  ok(wrongUser.message === wrongPass.message && wrongUser.code === wrongPass.code, "pesan galat sama untuk email tak dikenal dan kata sandi salah");
  for (let i = 0; i < 3; i++) login(rt, "owner@steradian.test", "salah-salah-123");
  const fifth = login(rt, "owner@steradian.test", "salah-salah-123");
  ok(fifth.code === "auth", "percobaan ke-5 masih dijawab sebagai salah biasa");
  const locked = login(rt, "owner@steradian.test", "AdminKuat-2026");
  ok(locked.code === "locked", "setelah 5 kali gagal, akun terkunci bahkan untuk kata sandi yang benar");
  rt.clock.offsetMs += 16 * MIN;
  ok(login(rt, "owner@steradian.test", "AdminKuat-2026").status === "ok", "kunci terbuka otomatis setelah 15 menit");
  const rt2 = fresh(); setupAdmin(rt2);
  for (let i = 0; i < 4; i++) login(rt2, "owner@steradian.test", "salah-salah-123");
  login(rt2, "owner@steradian.test", "AdminKuat-2026");
  for (let i = 0; i < 4; i++) login(rt2, "owner@steradian.test", "salah-salah-123");
  ok(login(rt2, "owner@steradian.test", "AdminKuat-2026").status === "ok", "login berhasil mengatur ulang hitungan gagal");
}

// ---------------------------------------------------------------- 4. peran
{
  const rt = fresh();
  const admin = setupAdmin(rt);
  const editor = makeUser(rt, admin.token, "edi@steradian.test", "editor");
  const viewer = makeUser(rt, admin.token, "vivi@steradian.test", "viewer");
  ok(call(rt, admin.token, "upsert", proj("p1", "Alpha")).status === "ok", "admin boleh menambah project");
  ok(call(rt, editor.token, "upsert", proj("p2", "Beta")).status === "ok", "editor boleh menambah project");
  ok(call(rt, viewer.token, "upsert", proj("p3", "Gamma")).code === "forbidden", "viewer TIDAK boleh menulis");
  ok(call(rt, viewer.token, "list").projects.length === 2, "viewer boleh membaca");
  ok(call(rt, editor.token, "delete", { id: "p2" }).code === "forbidden", "editor TIDAK boleh menghapus");
  ok(call(rt, viewer.token, "delete", { id: "p1" }).code === "forbidden", "viewer TIDAK boleh menghapus");
  for (const a of ["users_list", "users_create", "users_update", "users_reset"]) {
    ok(call(rt, editor.token, a, { email: "x@steradian.test", role: "viewer" }).code === "forbidden", `editor TIDAK boleh '${a}'`);
    ok(call(rt, viewer.token, a, { email: "x@steradian.test", role: "viewer" }).code === "forbidden", `viewer TIDAK boleh '${a}'`);
  }
  ok(call(rt, admin.token, "delete", { id: "p2" }).projects.length === 1, "admin boleh menghapus");
  const list = call(rt, admin.token, "users_list").users;
  ok(list.length === 3 && !JSON.stringify(list).includes("hash") && !JSON.stringify(list).includes("salt"), "daftar akun tidak memuat hash maupun salt");
  ok(call(rt, admin.token, "users_create", { email: "EDI@steradian.test", nama: "x", role: "viewer" }).code === "invalid", "email duplikat ditolak");
  ok(call(rt, admin.token, "users_create", { email: "bukan-email", nama: "x", role: "viewer" }).code === "invalid", "format email salah ditolak");
  ok(call(rt, admin.token, "users_create", { email: "z@steradian.test", nama: "x", role: "superuser" }).code === "invalid", "peran tidak dikenal ditolak");
}

// ---------------------------------------------------------------- 5. integritas data yang ditulis
{
  const rt = fresh();
  const admin = setupAdmin(rt);
  const editor = makeUser(rt, admin.token, "edi@steradian.test", "editor");
  const r = call(rt, editor.token, "upsert", { id: "p1", changes: { name: "Alpha", updatedBy: "Penyerang", updatedAt: "1999", hack: "x", id: "lain", blueText: "=SUM(1,2)", status: "A".repeat(5000) }, project: { id: "p1", panel: "right" } });
  const p = r.projects[0];
  ok(p.updatedBy === "EDI", `nama pengubah diisi server dari akun login, bukan kiriman klien (updatedBy=${p.updatedBy})`);
  ok(/^\d{2}\/\d{2}\/\d{4}, \d{2}\.\d{2}\.\d{2}$/.test(p.updatedAt) && p.updatedAt !== "1999", `waktu diisi server (${p.updatedAt})`);
  ok(p.id === "p1" && !("hack" in p), "id tidak bisa ditimpa dan kolom tidak dikenal diabaikan");
  ok(p.blueText === "=SUM(1,2)", "isi berawalan '=' disimpan sebagai teks biasa (tidak menjadi rumus)");
  ok(p.status.length === 2000, "isi sel dibatasi 2000 karakter");
  ok(p.panel === "right", "kolom project baru dari 'project' tersimpan");
  const r2 = call(rt, editor.token, "upsert", { id: "p1", changes: { waBadge: "baru" } });
  ok(r2.projects[0].waBadge === "baru" && r2.projects[0].name === "Alpha" && r2.projects[0].panel === "right", "ubah satu kolom tidak mengubah kolom lain");
}

// ---------------------------------------------------------------- 6. sesi: kedaluwarsa, perpanjangan, keluar
{
  const rt = fresh();
  const admin = setupAdmin(rt);
  rt.clock.offsetMs += 5 * HOUR;
  ok(call(rt, admin.token, "list").status === "ok", "sesi masih berlaku pada jam ke-5");
  rt.clock.offsetMs += 5 * HOUR;
  ok(call(rt, admin.token, "list").status === "ok", "sesi diperpanjang selama dipakai (jam ke-10 masih berlaku)");
  rt.clock.offsetMs += 7 * HOUR;
  ok(call(rt, admin.token, "list").code === "auth", "sesi yang tidak dipakai lebih dari 6 jam berakhir");
  const again = login(rt, "owner@steradian.test", "AdminKuat-2026");
  ok(call(rt, again.token, "logout").status === "ok" && call(rt, again.token, "list").code === "auth", "keluar (logout) langsung mematikan token");
}

// ---------------------------------------------------------------- 7. kelola akun dan pencabutan sesi
{
  const rt = fresh();
  const admin = setupAdmin(rt);
  const editor = makeUser(rt, admin.token, "edi@steradian.test", "editor");
  ok(call(rt, editor.token, "list").status === "ok", "editor aktif bisa membaca");
  call(rt, admin.token, "users_update", { email: "edi@steradian.test", role: "viewer" });
  ok(call(rt, editor.token, "list").code === "auth", "ubah peran mencabut sesi lama akun itu");
  const relog = login(rt, "edi@steradian.test", "KataSandi-Kuat-9");
  ok(call(rt, relog.token, "upsert", proj("p9", "X")).code === "forbidden", "peran baru (viewer) langsung berlaku");
  call(rt, admin.token, "users_update", { email: "edi@steradian.test", aktif: false });
  ok(call(rt, relog.token, "list").code === "auth", "menonaktifkan akun langsung mematikan sesinya");
  ok(login(rt, "edi@steradian.test", "KataSandi-Kuat-9").code === "auth", "akun nonaktif tidak bisa login");
  call(rt, admin.token, "users_update", { email: "edi@steradian.test", aktif: true });
  const rs = call(rt, admin.token, "users_reset", { email: "edi@steradian.test" });
  ok(rs.status === "ok" && rs.tempPassword.length === 12, "admin bisa mereset kata sandi (sandi sementara acak)");
  ok(login(rt, "edi@steradian.test", "KataSandi-Kuat-9").status === "error", "kata sandi lama tidak berlaku setelah reset");
  const l2 = login(rt, "edi@steradian.test", rs.tempPassword);
  ok(l2.mustChange === true, "setelah reset, wajib ganti kata sandi lagi");
  ok(call(rt, admin.token, "users_update", { email: "owner@steradian.test", role: "viewer" }).code === "invalid", "admin tidak bisa menurunkan peran dirinya sendiri");
  ok(call(rt, admin.token, "users_update", { email: "owner@steradian.test", aktif: false }).code === "invalid", "admin tidak bisa menonaktifkan dirinya sendiri");
  const admin2 = makeUser(rt, admin.token, "adm2@steradian.test", "admin");
  ok(call(rt, admin2.token, "users_update", { email: "owner@steradian.test", aktif: false }).status === "ok", "dengan dua admin, admin lain boleh menonaktifkan");
  ok(call(rt, admin2.token, "users_update", { email: "adm2@steradian.test", role: "editor" }).code === "invalid", "tetap tidak bisa mengubah peran sendiri");
}

// ---------------------------------------------------------------- 8. salt per akun, pemulihan admin
{
  const rt = fresh();
  const admin = setupAdmin(rt);
  rt.eval("createUser_('a@steradian.test','A','viewer',{password:'SamaSaja-12345',mustChange:false})");
  rt.eval("createUser_('b@steradian.test','B','viewer',{password:'SamaSaja-12345',mustChange:false})");
  const props = rt.props();
  ok(JSON.parse(props["u:a@steradian.test"]).hash !== JSON.parse(props["u:b@steradian.test"]).hash, "dua akun dengan kata sandi sama menghasilkan hash berbeda (salt per akun)");
  for (let i = 0; i < 5; i++) login(rt, "owner@steradian.test", "salah-salah-123");
  rt.run("resetKataSandiPemilik");
  const temp = rt.logs.join("\n").match(/Kata sandi sementara: (\S+)/g).pop().split(": ")[1];
  ok(login(rt, "owner@steradian.test", temp).status === "ok", "resetKataSandiPemilik memulihkan akses admin (dan membuka penguncian)");
  ok(call(rt, admin.token, "list").code === "auth", "sesi lama admin tidak berlaku setelah reset");
}

// ---------------------------------------------------------------- 9. papan kanban aktivitas PM
{
  const rt = fresh();
  const admin = setupAdmin(rt);
  const edi = makeUser(rt, admin.token, "edi@steradian.test", "editor");
  const eka = makeUser(rt, admin.token, "eka@steradian.test", "editor");
  const viewer = makeUser(rt, admin.token, "vivi@steradian.test", "viewer");
  const task = (token, id, changes) => call(rt, token, "task_upsert", { id, changes });

  ok(call(rt, "", "board").code === "auth", "kanban: papan tanpa login ditolak");
  const b0 = call(rt, viewer.token, "board");
  ok(b0.status === "ok" && Array.isArray(b0.tasks) && b0.tasks.length === 0 && Array.isArray(b0.projects), "kanban: viewer boleh membaca papan (awalnya kosong)");
  ok(rt.sheetNames().length === 1, "kanban: membaca papan TIDAK membuat tab baru");
  ok(b0.directory.length === 4 && b0.directory.every(d => Object.keys(d).sort().join() === "email,nama"), "kanban: daftar PIC hanya berisi email dan nama (tanpa peran, hash, salt)");
  ok(!JSON.stringify(b0.directory).includes("hash") && !JSON.stringify(b0.directory).includes("salt"), "kanban: daftar PIC tidak membocorkan data akun");

  ok(task(viewer.token, "t_view1", { title: "x" }).code === "forbidden", "kanban: viewer TIDAK boleh membuat kartu");
  ok(call(rt, viewer.token, "task_delete", { id: "t_view1" }).code === "forbidden", "kanban: viewer TIDAK boleh menghapus kartu");
  for (const bad of ["abc", "t_", "t_a b c d", "t_a;DROP", "x".repeat(80), ""]) {
    ok(task(edi.token, bad, { title: "x" }).code === "invalid", `kanban: id tidak valid ditolak (${JSON.stringify(bad).slice(0, 24)})`);
  }

  const c1 = task(edi.token, "t_aaaa1", { title: "  Kirim laporan SIK 3  ", projectId: "mks", assignee: "EDI@steradian.test", due: "2026-12-10", description: "=SUM(1,2)", createdBy: "Penyerang", updatedBy: "Penyerang" });
  ok(c1.status === "ok" && c1.tasks.length === 1, "kanban: editor membuat kartu");
  ok(rt.sheetNames().includes("Aktivitas PM"), "kanban: tab 'Aktivitas PM' dibuat otomatis saat kartu pertama");
  const t1 = c1.tasks[0];
  ok(t1.title === "Kirim laporan SIK 3" && t1.status === "todo" && t1.priority === "medium" && t1.assignee === "edi@steradian.test", "kanban: judul dirapikan, default status todo dan prioritas medium, email PIC huruf kecil");
  ok(t1.createdBy === "edi@steradian.test" && t1.updatedBy === "EDI", "kanban: pembuat dan pengubah diisi server, kiriman klien diabaikan");
  ok(t1.description === "=SUM(1,2)", "kanban: isi berawalan '=' tersimpan sebagai teks");
  ok(t1.order === "1000", "kanban: kartu pertama di kolom mendapat urutan 1000");
  const c2 = task(eka.token, "t_aaaa2", { title: "Rapat dengan BRI", status: "doing", priority: "high" });
  const c3 = task(eka.token, "t_aaaa3", { title: "Susun jadwal", status: "doing" });
  ok(c3.tasks.find(t => t.id === "t_aaaa2").order === "1000" && c3.tasks.find(t => t.id === "t_aaaa3").order === "2000", "kanban: kartu baru diletakkan di dasar kolom tujuannya");

  ok(task(edi.token, "t_aaaa4", {}).code === "invalid", "kanban: judul wajib untuk kartu baru");
  for (const [field, value, label] of [["status", "selesai", "status"], ["priority", "urgent", "prioritas"], ["due", "2026-02-30", "tenggat tanggal fiktif"], ["due", "10/12/2026", "tenggat format salah"], ["order", "abc", "urutan bukan angka"], ["assignee", "orang.asing@steradian.test", "PIC tidak dikenal"]]) {
    ok(task(edi.token, "t_bad01", { title: "x", [field]: value }).code === "invalid", `kanban: ${label} ditolak`);
  }
  ok(call(rt, edi.token, "board").tasks.every(t => t.id !== "t_bad01"), "kanban: kartu yang gagal validasi tidak tersimpan");
  ok(task(edi.token, "t_long1", { title: "J".repeat(500) }).tasks.find(t => t.id === "t_long1").title.length === 200, "kanban: judul dibatasi 200 karakter");

  // memindahkan kartu: hanya status dan urutan yang dikirim
  const mv = task(eka.token, "t_aaaa1", { status: "waiting", order: "1500.5" }).tasks.find(t => t.id === "t_aaaa1");
  ok(mv.status === "waiting" && mv.order === "1500.5", "kanban: pindah kolom dan urutan desimal tersimpan");
  ok(mv.title === "Kirim laporan SIK 3" && mv.projectId === "mks" && mv.due === "2026-12-10" && mv.priority === "medium", "kanban: memindahkan tidak mengubah kolom lain");
  ok(mv.createdBy === "edi@steradian.test" && mv.updatedBy === "EKA", "kanban: pembuat tetap, pengubah terakhir tercatat");

  // PIC yang dinonaktifkan
  call(rt, admin.token, "users_update", { email: "vivi@steradian.test", aktif: false });
  ok(task(edi.token, "t_aaaa1", { assignee: "vivi@steradian.test" }).code === "invalid", "kanban: akun nonaktif tidak bisa dijadikan PIC");
  ok(!call(rt, edi.token, "board").directory.some(d => d.email === "vivi@steradian.test"), "kanban: akun nonaktif hilang dari daftar PIC");
  ok(task(edi.token, "t_aaaa1", { assignee: "" }).tasks.find(t => t.id === "t_aaaa1").assignee === "", "kanban: PIC boleh dikosongkan");

  // hapus: pembuat atau admin
  ok(call(rt, eka.token, "task_delete", { id: "t_aaaa1" }).code === "forbidden", "kanban: editor TIDAK boleh menghapus kartu buatan orang lain");
  ok(call(rt, edi.token, "task_delete", { id: "t_aaaa1" }).tasks.every(t => t.id !== "t_aaaa1"), "kanban: pembuat boleh menghapus kartunya sendiri");
  ok(call(rt, admin.token, "task_delete", { id: "t_aaaa2" }).tasks.every(t => t.id !== "t_aaaa2"), "kanban: admin boleh menghapus kartu siapa pun");
  ok(call(rt, admin.token, "task_delete", { id: "t_tidakada" }).status === "ok", "kanban: menghapus kartu yang sudah tidak ada tidak galat");

  // akun yang wajib ganti kata sandi tidak boleh memakai papan
  const nu = call(rt, admin.token, "users_create", { email: "baru@steradian.test", nama: "Baru", role: "editor" });
  const nl = login(rt, "baru@steradian.test", nu.tempPassword);
  ok(call(rt, nl.token, "board").code === "mustchange", "kanban: akun belum ganti kata sandi sementara tidak bisa membuka papan");
}

console.log(`\n${total - failed} dari ${total} pengujian lulus.` + (failed ? ` ${failed} GAGAL.` : " SEMUA LULUS."));
process.exit(failed ? 1 : 0);
