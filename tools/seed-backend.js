// Memindahkan data project dari backend LAMA ke backend BARU (misalnya spreadsheet "All Data SDO Services Team").
// Hanya membaca dari sumber; menulis ke tujuan lewat aksi "upsert" yang sama dengan yang dipakai aplikasi.
//
// Pakai:   SEED_EMAIL=<email> SEED_PASSWORD=<kata-sandi> node tools/seed-backend.js <URL-backend-baru> [--dry]
//          --dry  hanya menampilkan apa yang akan dikirim, tanpa menulis
// Backend baru (versi 3) wajib login: pakai akun editor atau admin. Kata sandi diberikan lewat variabel lingkungan
// (bukan argumen) supaya tidak tercatat di riwayat perintah.
// Sumber:  LIVE_APPS_SCRIPT_URL di js/config.js (ganti nilainya SETELAH seed selesai, bukan sebelum)
// Penting: jalankan SEKALI, tepat sebelum beralih. Menjalankan ulang menimpa perubahan yang sudah dibuat di tujuan.

const fs = require("fs");
const path = require("path");

const FIELDS = ["panel", "name", "status", "score", "waBadge", "blueText", "blueStart", "blueEnd", "orangeText", "orangeStart", "orangeEnd", "greyText", "greyStart", "greyEnd", "redText", "redStart", "redEnd"];

function sourceUrl() {
  const cfg = fs.readFileSync(path.join(__dirname, "..", "js", "config.js"), "utf8");
  return cfg.match(/LIVE_APPS_SCRIPT_URL\s*=\s*"([^"]+)"/)[1];
}

// Google Sheets bisa mengubah "100%" menjadi 1 dan "40%" menjadi 0.4
function normalizeScore(v) {
  const s = String(v == null ? "" : v).trim();
  return /^(0(\.\d+)?|1(\.0+)?|\.\d+)$/.test(s) ? (Math.round(parseFloat(s) * 1000) / 10) + "%" : s;
}

(async () => {
  const target = process.argv[2];
  const dry = process.argv.includes("--dry");
  if (!target || !/^https?:\/\//.test(target)) {
    console.error("Pakai: node tools/seed-backend.js <URL-backend-baru> [--dry]");
    process.exit(1);
  }
  const src = sourceUrl();
  if (target === src) { console.error("URL tujuan sama dengan sumber. Berhenti."); process.exit(1); }

  const data = await (await fetch(src + "?t=" + Date.now())).json();
  const list = (data.projects || []).filter(p => p && p.id);
  console.log(`Sumber: ${list.length} project`);

  const post = async body => (await fetch(target, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) })).json();
  const email = process.env.SEED_EMAIL, password = process.env.SEED_PASSWORD;
  if (!email || !password) { console.error("Isi SEED_EMAIL dan SEED_PASSWORD (akun editor/admin di backend baru)."); process.exit(1); }
  const info = await (await fetch(target + (target.includes("?") ? "&" : "?") + "t=" + Date.now())).json();
  if (Number(info.version) < 3) { console.error("Tujuan belum memakai Code.gs versi 3 (dengan login). Berhenti."); process.exit(1); }
  const lg = await post({ action: "login", email, password });
  if (lg.status !== "ok") { console.error("Login ke backend tujuan gagal: " + lg.message); process.exit(1); }
  if (lg.mustChange) { console.error("Akun itu belum mengganti kata sandi sementara. Masuk lewat dashboard dan ganti dulu."); process.exit(1); }
  const token = lg.token;
  const before = await post({ action: "list", token });
  if (before.status === "error") { console.error("Backend tujuan menolak: " + before.message); process.exit(1); }
  const existing = (before.projects || []).length;
  console.log(`Tujuan: ${existing} project saat ini, versi API ${before.version}, masuk sebagai ${lg.user.email} (${lg.user.role})`);
  if (existing > 0 && !process.argv.includes("--force")) {
    console.error("Tujuan sudah berisi data. Berhenti supaya tidak menimpa. (Tambahkan --force bila memang sengaja.)");
    process.exit(1);
  }

  let n = 0;
  for (const p of list) {
    const full = {};
    FIELDS.forEach(f => { full[f] = f === "score" ? normalizeScore(p[f]) : (p[f] == null ? "" : String(p[f])); });
    const changes = { ...full }; // nama pengubah dan waktu diisi server dari akun yang login
    console.log(`${dry ? "[dry] " : ""}${++n}/${list.length} ${p.id} (${full.name})`);
    if (dry) continue;
    const out = await post({ action: "upsert", token, id: p.id, changes, project: { id: p.id, ...full } });
    if (out.status !== "ok") { console.error("Gagal pada " + p.id + ": " + out.message); process.exit(1); }
  }
  if (dry) return console.log("\nSelesai (dry run, tidak ada yang ditulis).");

  const after = await post({ action: "list", token });
  await post({ action: "logout", token });
  const ids = new Set((after.projects || []).map(p => p.id));
  const missing = list.filter(p => !ids.has(p.id)).map(p => p.id);
  console.log(`\nTujuan sekarang berisi ${ids.size} project. ` + (missing.length ? "HILANG: " + missing.join(", ") : "Semua project dari sumber ada."));
  process.exit(missing.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
