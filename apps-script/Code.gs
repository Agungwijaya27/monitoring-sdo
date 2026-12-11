/**
 * Backend Google Apps Script untuk Dashboard Monitoring Progress Project SDO (versi 3: dengan login).
 *
 * File yang harus ada di proyek Apps Script: Code.gs (file ini) dan Auth.gs. Billing.gs menyusul.
 * Langkah pemasangan lengkap: apps-script/PANDUAN-PASANG.md
 *
 * Perbedaan dengan versi 2:
 *  - SEMUA permintaan, termasuk membaca data, wajib login (token) dan lolos pengecekan peran.
 *    Membuka alamat /exec di browser hanya menampilkan status, tanpa data.
 *  - Nama pengubah ("updatedBy") dan waktu diisi OLEH SERVER dari akun yang login, bukan dari kiriman browser.
 *  - Hanya kolom yang dikenal (FIELDS) yang bisa ditulis, dengan batas panjang per sel.
 *  - Penulisan tetap dikunci (LockService) dan disimpan per kolom, semua sel sebagai teks.
 *
 * Syarat: baris 1 tab berisi nama kolom persis seperti FIELDS di bawah (id, panel, name, ...).
 * Kolom yang belum ada akan ditambahkan otomatis di sebelah kanan.
 */

const SHEET_NAME = ""; // kosong = sheet pertama. Untuk spreadsheet "All Data": isi dengan "Dashboard Project"

const FIELDS = [
  "id", "panel", "name", "status", "score", "waBadge",
  "blueText", "blueStart", "blueEnd",
  "orangeText", "orangeStart", "orangeEnd",
  "greyText", "greyStart", "greyEnd",
  "redText", "redStart", "redEnd",
  "updatedBy", "updatedAt"
];

// Papan kanban aktivitas PM disimpan di tab terpisah; tab dibuat otomatis saat kartu pertama disimpan.
const TASKS_SHEET_NAME = "Aktivitas PM";
const TASK_FIELDS = [
  "id", "title", "description", "projectId", "assignee", "status", "priority", "due", "order",
  "createdBy", "createdAt", "updatedBy", "updatedAt"
];
const TASK_STATUSES = ["todo", "doing", "waiting", "done"];
const TASK_PRIORITIES = ["low", "medium", "high"];

const API_VERSION = 3;
const MAX_CELL_CHARS = 2000;
const TIME_ZONE = "Asia/Jakarta";

// aksi yang mengubah data: dijalankan satu per satu dengan kunci
const LOCKED_ACTIONS = {
  upsert: true, "delete": true, task_upsert: true, task_delete: true,
  ganti_password: true, users_create: true, users_update: true, users_reset: true
};

/** Alamat /exec dibuka di browser: hanya status, TANPA data. */
function doGet() {
  return json_({ status: "ok", version: API_VERSION, auth: "required" });
}

function doPost(e) {
  let lock = null;
  let locked = false;
  try {
    let body;
    try {
      body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    } catch (parseErr) {
      throw authError_("invalid", "Permintaan tidak valid.");
    }
    const action = String(body.action || "");
    if (action === "login") return json_(login_(body));

    const sess = requireSession_(body.token, action);
    if (LOCKED_ACTIONS[action]) {
      lock = LockService.getScriptLock();
      lock.waitLock(30000);
      locked = true;
    }
    return json_(handleAction_(action, body, sess));
  } catch (err) {
    return json_({ status: "error", version: API_VERSION, code: (err && err.code) || "server", message: String((err && err.message) || err) });
  } finally {
    if (locked) { try { lock.releaseLock(); } catch (ignore) {} }
  }
}

function handleAction_(action, body, sess) {
  switch (action) {
    case "me": return actionMe_(sess);
    case "logout": return actionLogout_(sess);
    case "ganti_password": return actionChangePassword_(body, sess);
    case "users_list": return actionUsersList_();
    case "users_create": return actionUsersCreate_(body);
    case "users_update": return actionUsersUpdate_(body, sess);
    case "users_reset": return actionUsersReset_(body);
    case "list": {
      const sh = getSheet_();
      return { status: "ok", version: API_VERSION, projects: readProjects_(sh, getHeaders_(sh, false)) };
    }
    case "team_data": return readTeamData_();
    case "board": {
      // satu panggilan untuk papan kanban: project (untuk pilihan dan nama), aktivitas, dan daftar akun aktif (PIC)
      const sh = getSheet_();
      return {
        status: "ok", version: API_VERSION, projects: readProjects_(sh, getHeaders_(sh, false)),
        tasks: readTasks_(), directory: directory_()
      };
    }
    case "task_upsert": {
      taskUpsert_(body, sess.user);
      SpreadsheetApp.flush();
      return { status: "ok", version: API_VERSION, tasks: readTasks_() };
    }
    case "task_delete": {
      taskDelete_(body, sess.user);
      SpreadsheetApp.flush();
      return { status: "ok", version: API_VERSION, tasks: readTasks_() };
    }
    case "upsert":
    case "delete": {
      const sh = getSheet_();
      const headers = getHeaders_(sh, true);
      if (action === "upsert") upsert_(sh, headers, body, sess.user); else delete_(sh, headers, body);
      SpreadsheetApp.flush();
      return { status: "ok", version: API_VERSION, projects: readProjects_(sh, headers) };
    }
    default:
      throw authError_("invalid", "Aksi tidak dikenal.");
  }
}

// ---------------------------------------------------------------------------

/** Hanya kolom yang dikenal, tanpa id/updatedBy/updatedAt (diisi server), dengan batas panjang. */
function sanitizeFields_(obj) {
  const out = {};
  Object.keys(obj || {}).forEach(function (k) {
    if (FIELDS.indexOf(k) < 0 || k === "id" || k === "updatedBy" || k === "updatedAt") return;
    out[k] = toText_(obj[k]).slice(0, MAX_CELL_CHARS);
  });
  return out;
}

function nowLocal_() {
  return Utilities.formatDate(new Date(), TIME_ZONE, "dd/MM/yyyy, HH.mm.ss");
}

function upsert_(sh, headers, body, user) {
  const id = String(body.id || "").trim();
  if (!id || id.length > 100) throw authError_("invalid", "id project kosong atau tidak valid");
  const changes = sanitizeFields_(body.changes);
  const meta = { updatedBy: user.nama || user.email, updatedAt: nowLocal_() };
  const rowNum = findRow_(sh, headers, id);

  if (rowNum > 0) {
    // Update hanya kolom yang dikirim
    const range = sh.getRange(rowNum, 1, 1, headers.length);
    const row = range.getDisplayValues()[0];
    Object.keys(Object.assign({}, changes, meta)).forEach(function (k) {
      const col = headers.indexOf(k);
      if (col >= 0) row[col] = toText_(k in meta ? meta[k] : changes[k]);
    });
    range.setNumberFormat("@").setValues([row]);
  } else {
    // Project baru
    const full = Object.assign({}, sanitizeFields_(body.project), changes, meta, { id: id });
    const row = headers.map(function (h) { return h ? toText_(full[h]) : ""; });
    const target = sh.getRange(sh.getLastRow() + 1, 1, 1, headers.length);
    target.setNumberFormat("@").setValues([row]);
  }
}

function delete_(sh, headers, body) {
  const id = String(body.id || "").trim();
  if (!id) throw authError_("invalid", "id project kosong");
  const rowNum = findRow_(sh, headers, id);
  if (rowNum > 0) sh.deleteRow(rowNum);
}

function findRow_(sh, headers, id) {
  const idCol = headers.indexOf("id") + 1;
  const n = sh.getLastRow() - 1;
  if (n < 1) return -1;
  const ids = sh.getRange(2, idCol, n, 1).getDisplayValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === id) return i + 2;
  }
  return -1;
}

function readProjects_(sh, headers) {
  const n = sh.getLastRow() - 1;
  if (n < 1 || headers.indexOf("id") < 0) return [];
  const values = sh.getRange(2, 1, n, headers.length).getDisplayValues();
  const list = [];
  values.forEach(function (row) {
    const p = {};
    headers.forEach(function (h, j) { if (h) p[h] = row[j]; });
    if (String(p.id || "").trim()) list.push(p);
  });
  return list;
}

function getHeaders_(sh, createMissing) {
  return getHeadersFor_(sh, FIELDS, createMissing);
}

function getHeadersFor_(sh, fields, createMissing) {
  const lastCol = Math.max(sh.getLastColumn(), 1);
  let headers = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
  if (headers.every(function (h) { return !h; })) headers = [];

  if (headers.length && headers.indexOf("id") < 0) {
    throw new Error("Baris 1 tab '" + sh.getName() + "' tidak punya kolom 'id'. Periksa SHEET_NAME / nama kolom di Code.gs.");
  }

  if (createMissing) {
    const missing = fields.filter(function (f) { return headers.indexOf(f) < 0; });
    if (missing.length) {
      sh.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
      headers = headers.concat(missing);
    }
  }
  return headers;
}

// ---------------------------------------------------------------------------
// Papan kanban aktivitas PM

/** Akun aktif untuk pilihan penanggung jawab (PIC). Hanya email dan nama; tidak ada peran atau data akun lain. */
function directory_() {
  return allUsers_().filter(function (u) { return u.aktif; })
    .map(function (u) { return { email: u.email, nama: u.nama }; })
    .sort(function (a, b) { return String(a.nama).toLowerCase() < String(b.nama).toLowerCase() ? -1 : 1; });
}

function readTasks_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TASKS_SHEET_NAME);
  if (!sh) return [];
  return readProjects_(sh, getHeadersFor_(sh, TASK_FIELDS, false));
}

function validDate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Memvalidasi kolom aktivitas yang dikirim. Hanya kolom yang ada di input yang diperiksa dan dikembalikan. */
function sanitizeTask_(input, isNew) {
  const c = input || {};
  const out = {};
  if ("title" in c || isNew) {
    const t = toText_(c.title).trim();
    if (!t) throw authError_("invalid", "Judul aktivitas wajib diisi.");
    out.title = t.slice(0, 200);
  }
  if ("description" in c) out.description = toText_(c.description).slice(0, MAX_CELL_CHARS);
  if ("projectId" in c) {
    const p = toText_(c.projectId).trim();
    if (p.length > 100) throw authError_("invalid", "id project terlalu panjang.");
    out.projectId = p;
  }
  if ("assignee" in c) {
    const a = normEmail_(c.assignee);
    if (a) {
      const u = getUser_(a);
      if (!u || !u.aktif) throw authError_("invalid", "Penanggung jawab tidak dikenal atau sudah nonaktif.");
    }
    out.assignee = a;
  }
  if ("status" in c) {
    if (TASK_STATUSES.indexOf(c.status) < 0) throw authError_("invalid", "Status tidak valid.");
    out.status = c.status;
  }
  if ("priority" in c) {
    if (TASK_PRIORITIES.indexOf(c.priority) < 0) throw authError_("invalid", "Prioritas tidak valid.");
    out.priority = c.priority;
  }
  if ("due" in c) {
    const d = toText_(c.due).trim();
    if (d && !validDate_(d)) throw authError_("invalid", "Tenggat harus berbentuk tanggal yang valid (YYYY-MM-DD).");
    out.due = d;
  }
  if ("order" in c) {
    const n = Number(c.order);
    if (!isFinite(n) || Math.abs(n) > 1e12) throw authError_("invalid", "Urutan tidak valid.");
    out.order = String(n);
  }
  return out;
}

function taskUpsert_(body, user) {
  const id = String(body.id || "").trim();
  if (!/^t_[A-Za-z0-9_-]{4,60}$/.test(id)) throw authError_("invalid", "id aktivitas tidak valid.");
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(TASKS_SHEET_NAME) || ss.insertSheet(TASKS_SHEET_NAME);
  const headers = getHeadersFor_(sh, TASK_FIELDS, true);
  const rowNum = findRow_(sh, headers, id);
  const isNew = rowNum < 0;
  const changes = sanitizeTask_(body.changes, isNew);
  const meta = { updatedBy: user.nama || user.email, updatedAt: nowLocal_() };

  if (isNew) {
    changes.status = changes.status || "todo";
    changes.priority = changes.priority || "medium";
    if (changes.order === undefined) {
      // letakkan di dasar kolom tujuan
      const max = readProjects_(sh, headers).filter(function (r) { return r.status === changes.status; })
        .reduce(function (m, r) { return Math.max(m, Number(r.order) || 0); }, 0);
      changes.order = String(max + 1000);
    }
    const full = Object.assign({ description: "", projectId: "", assignee: "", due: "" }, changes, meta,
      { id: id, createdBy: user.email, createdAt: nowLocal_() });
    const row = headers.map(function (h) { return h ? toText_(full[h]) : ""; });
    sh.getRange(sh.getLastRow() + 1, 1, 1, headers.length).setNumberFormat("@").setValues([row]);
    return;
  }

  const range = sh.getRange(rowNum, 1, 1, headers.length);
  const row = range.getDisplayValues()[0];
  const merged = Object.assign({}, changes, meta);
  Object.keys(merged).forEach(function (k) {
    const col = headers.indexOf(k);
    if (col >= 0) row[col] = toText_(merged[k]);
  });
  range.setNumberFormat("@").setValues([row]);
}

function taskDelete_(body, user) {
  const id = String(body.id || "").trim();
  if (!id) throw authError_("invalid", "id aktivitas kosong.");
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TASKS_SHEET_NAME);
  if (!sh) return;
  const headers = getHeadersFor_(sh, TASK_FIELDS, false);
  const rowNum = findRow_(sh, headers, id);
  if (rowNum < 0) return;
  const row = sh.getRange(rowNum, 1, 1, headers.length).getDisplayValues()[0];
  const creator = normEmail_(row[headers.indexOf("createdBy")]);
  if (user.role !== "admin" && creator !== user.email) {
    throw authError_("forbidden", "Hanya pembuat aktivitas atau admin yang boleh menghapusnya.");
  }
  sh.deleteRow(rowNum);
}

// Rekap tim dibaca setelah login, dari tab yang sama untuk semua pengguna.
// Tidak membuat tab, mengubah tanggal kosong, atau mengubah data saat membaca.
function readTeamData_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName("Tim Project");
  if (!sh) throw authError_("team_setup", "Tab Tim Project belum tersedia di Spreadsheet aplikasi.");
  const headers = getHeadersFor_(sh, [], false);
  if (headers.indexOf("name") < 0) throw authError_("team_setup", "Tab Tim Project harus memiliki kolom id dan name.");
  const seen = {};
  const members = readProjects_(sh, headers).map(function (r) {
    if (seen[r.id]) throw authError_("team_setup", "Ada id anggota ganda di tab Tim Project: " + r.id);
    seen[r.id] = true;
    const issues = teamArray_(r.issues).filter(function (v) { return typeof v === "string"; });
    function date(value, label) {
      let s = String(value || "").trim();
      if (!s) return "";
      const local = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (local) s = local[3] + "-" + ("0" + local[2]).slice(-2) + "-" + ("0" + local[1]).slice(-2);
      if (validDate_(s)) return s;
      issues.push(label + " tidak valid di sumber: " + String(value).slice(0, 100));
      return "";
    }
    const joined = date(r.joined, "Tanggal join SDO");
    const start = date(r.start, "Tanggal join project");
    const end = date(r.end, "Tanggal selesai penempatan");
    const contractEnd = date(r.contractEnd, "Tanggal akhir kontrak");
    if (joined && start && start < joined) issues.push("Join project sebelum join SDO; periksa tanggal sumber.");
    return {
      id: r.id, name: r.name || "Nama belum diisi", role: r.role || "", joined: joined,
      projectPic: r.projectPic || "", onboardingPic: r.onboardingPic || "", contractEnd: contractEnd,
      imported: String(r.imported).toLowerCase() !== "false",
      onboardingPending: String(r.onboardingPending).toLowerCase() === "true",
      sources: teamArray_(r.sources).filter(function (v) { return v && typeof v.sheet === "string" && Number(v.row) > 0; }),
      issues: issues,
      placements: r.projectId || r.project || r.client || start || end ? [{
        projectId: r.projectId || "", project: r.project || "", client: r.client || "", start: start, end: end
      }] : []
    };
  });
  const projects = {};
  const catalog = ss.getSheetByName("Daftar Project");
  if (catalog) readProjects_(catalog, getHeadersFor_(catalog, [], false)).forEach(function (p) {
    projects[p.id] = { id: p.id, name: p.name || p.id };
  });
  members.forEach(function (m) { m.placements.forEach(function (p) {
    if (p.projectId && !projects[p.projectId]) projects[p.projectId] = { id: p.projectId, name: p.project || p.projectId };
  }); });
  return { status: "ok", version: API_VERSION, source: { kind: "sheets", file: "Tim Project" },
    members: members, projects: Object.keys(projects).map(function (id) { return projects[id]; }) };
}

function teamArray_(value) {
  try { const v = JSON.parse(value || "[]"); return Array.isArray(v) ? v : []; }
  catch (_) { return []; }
}

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = SHEET_NAME ? ss.getSheetByName(SHEET_NAME) : ss.getSheets()[0];
  if (!sh) throw new Error("Tab '" + SHEET_NAME + "' tidak ditemukan");
  return sh;
}

/**
 * PEMERIKSAAN SEBELUM DEPLOY (hanya membaca, tidak mengubah apa pun).
 * Di editor Apps Script: pilih fungsi "cekStruktur" di menu atas -> Run -> lihat hasilnya di "Execution log".
 * Jika muncul peringatan kolom 'id' tidak ada, JANGAN deploy dulu.
 */
function cekStruktur() {
  const sh = getSheet_();
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const headers = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function (h) { return String(h).trim(); });
  const empty = headers.every(function (h) { return !h; });
  const missing = FIELDS.filter(function (f) { return headers.indexOf(f) < 0; });
  const lines = [
    "Tab: " + sh.getName(),
    "Jumlah baris data (di luar header): " + Math.max(sh.getLastRow() - 1, 0)
  ];
  if (empty) {
    lines.push("Tab masih KOSONG: aman. Baris header dibuat otomatis saat data pertama disimpan.");
  } else {
    lines.push("Header baris 1: " + headers.join(" | "));
    lines.push(headers.indexOf("id") < 0 ? "!! KOLOM 'id' TIDAK ADA - JANGAN DEPLOY DULU" : "Kolom id: ada");
    lines.push(missing.length ? "Kolom yang akan ditambahkan otomatis: " + missing.join(", ") : "Semua kolom sudah ada");
  }
  Logger.log(lines.join("\n"));
  return lines.join("\n");
}

function toText_(v) {
  return v == null ? "" : String(v);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
