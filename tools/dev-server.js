// Server uji lokal: menyajikan aplikasi DAN menjalankan backend Apps Script ASLI (Code.gs + Auth.gs) di /api
// lewat tools/gas-mock.js. Menyimpan di sini TIDAK menyentuh Google Sheets.
//
// Pakai:   node tools/dev-server.js        lalu buka http://127.0.0.1:8765/
// Reset:   hapus folder tools/dev-state/   (data uji dan akun dibuat ulang dari tools/dev-data.json)
// Opsi:    PORT=8766  DEV_STATE_DIR=folder  DEV_EMPTY=1 (mulai tanpa project)
//
// Akun uji (hanya untuk server lokal ini):
//   admin@dev.local  / Dev-Admin-2026     peran admin
//   editor@dev.local / Dev-Editor-2026    peran editor
//   viewer@dev.local / Dev-Viewer-2026    peran viewer

const http = require("http");
const fs = require("fs");
const path = require("path");
const { createRuntime } = require("./gas-mock");

const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT || 8765);
const STATE_DIR = process.env.DEV_STATE_DIR || path.join(__dirname, "dev-state");
const SEED_FILE = path.join(__dirname, "dev-data.json");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".md": "text/plain; charset=utf-8", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml" };
const DEV_ACCOUNTS = [
  ["admin@dev.local", "Admin Uji", "admin", "Dev-Admin-2026"],
  ["editor@dev.local", "Editor Uji", "editor", "Dev-Editor-2026"],
  ["viewer@dev.local", "Viewer Uji", "viewer", "Dev-Viewer-2026"]
];
const SAMPLE = [
  { id: "contoh1", panel: "left", name: "Contoh Project A", status: "On Track", score: "100%", waBadge: "-", blueText: "Total Fitur Pekerjaan 12 Bulan = 100 Fitur", blueStart: "01/26", blueEnd: "12/26", orangeText: "SIK Yang Sudah Rilis = 40 Fitur", orangeStart: "02/26", orangeEnd: "06/26", greyText: "Sisa fitur = 60 Fitur", greyStart: "07/26", greyEnd: "12/26", redText: "-", redStart: "01/26", redEnd: "01/26" },
  { id: "contoh2", panel: "right", name: "Contoh Project B", status: "At Risk", score: "-", waBadge: "-", blueText: "Total Pekerjaan 6 Bulan", blueStart: "03/26", blueEnd: "08/26", orangeText: "-", orangeStart: "03/26", orangeEnd: "03/26", greyText: "-", greyStart: "03/26", greyEnd: "03/26", redText: "-", redStart: "03/26", redEnd: "03/26" }
];

function seedRows(fields) {
  let projects = [];
  if (process.env.DEV_EMPTY !== "1") {
    try { projects = JSON.parse(fs.readFileSync(SEED_FILE, "utf8")); } catch (e) { projects = SAMPLE; }
  }
  return [fields.slice(), ...projects.map(p => fields.map(f => (p[f] == null ? "" : String(p[f]))))];
}

// Runtime pertama hanya untuk membaca daftar kolom; kemudian dibuat ulang dengan data awal bila belum ada.
const probe = createRuntime();
const FIELDS = probe.eval("FIELDS");
const fresh = !fs.existsSync(path.join(STATE_DIR, "sheet.json"));
const rt = createRuntime({ persistDir: STATE_DIR, initialGrid: seedRows(FIELDS) });
if (fresh) rt.persist();
if (!Object.keys(rt.props()).some(k => k.startsWith("u:"))) {
  DEV_ACCOUNTS.forEach(([email, nama, role, pw]) => rt.eval(`createUser_(${JSON.stringify(email)},${JSON.stringify(nama)},${JSON.stringify(role)},{password:${JSON.stringify(pw)},mustChange:false})`));
  rt.persist();
}

// Contoh kartu kanban agar papan tidak kosong saat dicoba (dibuat lewat backend sungguhan, sebagai akun admin uji)
if (process.env.DEV_EMPTY !== "1" && !rt.sheetNames().includes("Aktivitas PM")) {
  const tok = rt.call({ action: "login", email: "admin@dev.local", password: "Dev-Admin-2026" }).token;
  const projIds = rt.sheetGrid().slice(1).map(r => r[0]).filter(Boolean);
  const day = n => { const d = new Date(Date.now() + n * 864e5), p = x => String(x).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const demo = [
    ["Susun jadwal SIK berikutnya", "todo", "medium", 0, "editor@dev.local", day(7), "Cocokkan dengan rencana go-live di tabel Billing."],
    ["Siapkan bahan rapat mingguan BRI", "todo", "low", 1, "admin@dev.local", day(3), ""],
    ["Kirim BA Deploy SIK 4", "doing", "high", 0, "editor@dev.local", day(1), "Menunggu tanda tangan Dept Head."],
    ["Follow up tagihan termin 2", "doing", "high", 2, "admin@dev.local", day(-2), "Sudah lewat tenggat, perlu eskalasi."],
    ["Tunggu persetujuan addendum", "waiting", "medium", 3, "", day(14), "Menunggu keputusan dari pihak BRI."],
    ["Review hasil UAT", "waiting", "medium", 1, "editor@dev.local", "", ""],
    ["Kirim laporan bulanan Oktober", "done", "medium", 0, "admin@dev.local", day(-10), ""]
  ];
  demo.forEach(([title, status, priority, pi, assignee, due, description], i) => {
    rt.call({ action: "task_upsert", token: tok, id: "t_demo" + (i + 1), changes: { title, status, priority, assignee, due, description, projectId: projIds[pi] || "" } });
  });
  rt.call({ action: "logout", token: tok });
  rt.persist();
}

function json(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function handleApi(req, res) {
  if (req.method === "GET") return json(res, 200, rt.get());
  if (req.method !== "POST") return json(res, 405, { status: "error", code: "invalid", message: "Metode tidak didukung" });
  let raw = "";
  req.on("data", c => { raw += c; if (raw.length > 1e6) req.destroy(); });
  req.on("end", () => {
    // Data pribadi dari workbook hanya tersedia di server lokal, sesudah login.
    let input;
    try { input = JSON.parse(raw); } catch (_) {}
    if (input && input.action === "preview_data") {
      const auth = rt.call({ action: "list", token: input.token });
      if (auth.status !== "ok") return json(res, 200, auth);
      try {
        const preview = JSON.parse(fs.readFileSync(path.join(__dirname, "dev-preview.json"), "utf8"));
        return json(res, 200, { status: "ok", ...preview });
      } catch (_) {
        return json(res, 200, { status: "error", code: "local_data", message: "Data Excel lokal belum diimpor. Jalankan tools/import-local-workbook.py terlebih dahulu." });
      }
    }
    const out = rt.call(raw);
    if (out.status === "ok" && /"action":"(upsert|delete|users_[a-z]+|ganti_password)"/.test(raw)) {
      const a = raw.match(/"action":"([^"]+)"/)[1];
      console.log(`[api] ${a}${out.user ? " " + out.user.email : ""}`);
    }
    json(res, 200, out);
  });
}

function serveStatic(req, res) {
  let rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.normalize(path.join(ROOT, rel));
  const blocked = /(^|[\\/])(\.git|tools|node_modules|apps-script)([\\/]|$)/.test(path.relative(ROOT, file));
  if (!file.startsWith(ROOT) || blocked || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); return res.end("Not found");
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(file).pipe(res);
}

http.createServer((req, res) => {
  if (new URL(req.url, "http://x").pathname === "/api") return handleApi(req, res);
  serveStatic(req, res);
}).listen(PORT, "127.0.0.1", () => {
  const n = rt.sheetGrid().length - 1;
  console.log(`\nServer uji berjalan: http://127.0.0.1:${PORT}/   (${n} project, data di ${path.relative(ROOT, STATE_DIR)})`);
  console.log("Akun uji:");
  DEV_ACCOUNTS.forEach(([email, , role, pw]) => console.log(`  ${email.padEnd(18)} ${pw.padEnd(16)} ${role}`));
  console.log("Tekan Ctrl+C untuk berhenti.");
});
