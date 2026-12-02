/**
 * Pembaca tab "Project Billing Tracker 2026" (HANYA MEMBACA; tidak pernah menulis ke tab itu).
 *
 * Mengubah baris per SIK menjadi satu kartu per project untuk dashboard:
 *   tab Billing  --(parseBillingGrid_)-->  daftar project + baris SIK  --(deriveCard_)-->  kartu dashboard
 *
 * Fungsi-fungsi di bagian atas file ini MURNI (tidak memakai layanan Apps Script), jadi bisa diuji di Node:
 *   tools/billing-prototype.js
 *
 * Aturan baca (lihat BRD bagian 12.4 dan 12.5):
 *  - Kolom dicari lewat NAMA HEADER, bukan nomor kolom.
 *  - Project baru dimulai pada baris yang kolom "Nama Project"-nya terisi; baris berikutnya milik project itu
 *    sampai ada nama project berikutnya (sel di-merge hanya berisi nilai di baris pertama).
 *  - Baris/project yang DISEMBUNYIKAN di sheet diabaikan.
 *  - Sebuah SIK dianggap "sudah berjalan" bila Status Billing = Done / On Progress, atau ada angka fitur go-live atau
 *    release, atau tanggal penagihan (BA) terisi.
 *  - Arti kolom Go-Live dan Di Release berbeda antar project (kumulatif atau per SIK), jadi jumlah fitur yang sudah rilis
 *    ditentukan dari nilai yang SALING COCOK di antara keempat kandidat (terakhir/jumlah dari kedua kolom); bila tidak
 *    ada yang cocok, dipakai jumlah Go-Live dan dikeluarkan PERINGATAN.
 *  - Skor project = rata-rata Score Billing (kolom Q) semua SIK yang terisi.
 *  - Status project = yang terburuk di antara status semua SIK (Off Track > At Risk > On Track).
 */

var BILLING_HEADERS = {
  name: "nama project", resource: "total resource", start: "starting period", end: "end period",
  scheme: "skema pembayaran", sik: "sik", plan: "plan periode golive/plan release sik",
  doc: "periode dokumen sik release", ba: "periode penagihan (ba dicreate)", total: "jumlah fitur keseluruhan",
  golive: "jumlah fitur yang sudah go - live", released: "jumlah fitur yang di release",
  remain: "jumlah fitur yang belum di release", billing: "status billing", score: "score billing",
  status: "status", note: "note"
};

var BILLING_REQUIRED = ["name", "sik", "plan", "doc", "ba", "golive", "released", "billing", "score", "status"];

var MONTH_NAMES_ = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 };

// ---------------------------------------------------------------- util sel

function text_(v) { return v == null ? "" : String(v).replace(/\s+/g, " ").trim(); }
function isBlankText_(s) { return s === "" || s === "-"; }
function normHeader_(v) { return text_(v).toLowerCase(); }

function pad2_(n) { return (n < 10 ? "0" : "") + n; }
function mmyy_(p) { return p ? pad2_(p.m) + "/" + pad2_(p.y % 100) : null; }
function ym_(p) { return p.y * 12 + (p.m - 1); }
function fromYm_(n) { return { y: Math.floor(n / 12), m: (n % 12) + 1 }; }

/** Angka dari sel: 24, "96 Fitur" -> 96, "Min 18" -> 18, "N/A" atau "-" -> null. */
function parseNumber_(v) {
  if (typeof v === "number") return isNaN(v) ? null : v;
  var s = text_(v);
  if (isBlankText_(s)) return null;
  var m = s.match(/(\d+(?:[.,]\d+)?)/);
  return m ? parseFloat(m[1].replace(",", ".")) : null;
}

/** Satuan dari teks "96 Fitur", "170 CM", "2000 Slab" -> "Fitur" / "CM" / "Slab"; selain itu null. */
function parseUnit_(v) {
  var m = text_(v).match(/\d+(?:[.,]\d+)?\s*([A-Za-z]+)/);
  return m && !/^(n|min)$/i.test(m[1]) ? m[1] : null;
}

/**
 * Semua bulan yang terbaca dari sebuah sel: objek Date, "D:2026-05-31" (ekspor uji), "dd/mm/yyyy", atau teks seperti
 * "16 Dec 2025 (SPK)", "15% -> 2 Oct 2026", "Termin 1 - 20% (Jun 2026)", "Mar - Apr 2027", "5 Des 2026".
 * Hasil: [{y, m, d}] berurutan sesuai kemunculan (d bisa null).
 */
function parseMonths_(v) {
  if (v instanceof Date) return [{ y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate() }];
  var s = text_(v);
  if (isBlankText_(s)) return [];
  var iso = s.match(/^D:(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return [{ y: +iso[1], m: +iso[2], d: +iso[3] }];
  var out = [], m;
  var reNum = /(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/g;
  while ((m = reNum.exec(s))) {
    if (+m[2] >= 1 && +m[2] <= 12) out.push({ y: +m[3], m: +m[2], d: +m[1] });
  }
  if (out.length) return out;
  var years = [], y;
  var reYear = /\b(20\d{2})\b/g;
  while ((y = reYear.exec(s))) years.push({ i: y.index, y: +y[1] });
  if (!years.length) return out;
  var reMon = /\b(jan|feb|mar|apr|mei|may|jun|jul|agu|aug|sep|okt|oct|nov|des|dec)[a-z]*\.?/gi;
  while ((m = reMon.exec(s))) {
    var year = null, k;
    for (k = 0; k < years.length; k++) { if (years[k].i > m.index) { year = years[k].y; break; } }
    if (year == null) year = years[years.length - 1].y;
    var before = s.slice(Math.max(0, m.index - 4), m.index).match(/(\d{1,2})\s*$/);
    out.push({ y: year, m: MONTH_NAMES_[m[1].toLowerCase()], d: before ? +before[1] : null });
  }
  return out;
}

function statusFromText_(s) {
  var t = text_(s).toLowerCase();
  if (!t) return null;
  if (t.indexOf("🔴") >= 0 || t.indexOf("off track") >= 0) return "Off Track";
  if (t.indexOf("🟡") >= 0 || t.indexOf("at risk") >= 0) return "At Risk";
  if (t.indexOf("🟢") >= 0 || t.indexOf("on track") >= 0) return "On Track";
  return null;
}

// ---------------------------------------------------------------- struktur tabel

/** rows: [{ r: nomor baris 1-based, hidden: boolean, v: [nilai sel kolom A, B, C, ...] }] */
function findHeader_(rows) {
  for (var i = 0; i < Math.min(rows.length, 15); i++) {
    var v = rows[i].v, col = {}, k, j;
    var hasName = false;
    for (j = 0; j < v.length; j++) { if (normHeader_(v[j]) === BILLING_HEADERS.name) hasName = true; }
    if (!hasName) continue;
    for (k in BILLING_HEADERS) {
      for (j = 0; j < v.length; j++) {
        if (normHeader_(v[j]) === BILLING_HEADERS[k] && col[k] == null) { col[k] = j; break; }
      }
    }
    var missing = BILLING_REQUIRED.filter(function (key) { return col[key] == null; });
    if (missing.length) throw new Error("Kolom wajib tidak ditemukan di header Billing Tracker: " + missing.join(", "));
    return { index: i, col: col };
  }
  throw new Error("Baris header ('Nama Project') tidak ditemukan di Billing Tracker.");
}

function toSikRow_(row, col) {
  var v = row.v;
  var billing = text_(v[col.billing]).toLowerCase();
  var golive = parseNumber_(v[col.golive]);
  var released = parseNumber_(v[col.released]);
  var plan = parseMonths_(v[col.plan]), doc = parseMonths_(v[col.doc]), ba = parseMonths_(v[col.ba]);
  var score = typeof v[col.score] === "number" ? v[col.score] : parseNumber_(v[col.score]);
  var done = billing === "done" || billing === "on progress" || (golive || 0) > 0 || (released || 0) > 0 || ba.length > 0;
  // Posisi bar rilis HANYA dari "Periode Dokumen SIK Release". BA (penagihan) dan tanggal rencana tidak dipakai di sini.
  var monthSrc = doc[0] || null;
  return {
    row: row.r, label: text_(v[col.sik]), plan: plan, doc: doc, ba: ba, golive: golive, released: released,
    billing: billing, score: score, status: statusFromText_(v[col.status]), done: done,
    month: monthSrc, planEnd: plan[plan.length - 1] || null
  };
}

/**
 * Mengelompokkan baris menjadi project. Mengembalikan { projects: [...], skipped: [nama project yang di-hide] }.
 */
function parseBillingGrid_(rows) {
  var H = findHeader_(rows), col = H.col, groups = [], cur = null, i;
  for (i = H.index + 1; i < rows.length; i++) {
    var row = rows[i], name = text_(row.v[col.name]);
    if (name) { cur = { name: name, first: row, rows: [] }; groups.push(cur); }
    if (cur) cur.rows.push(row);
  }
  var projects = [], skipped = [];
  groups.forEach(function (g) {
    if (g.first.hidden) { skipped.push(g.name); return; }
    var visible = g.rows.filter(function (r) { return !r.hidden; });
    var siks = visible.map(function (r) { return toSikRow_(r, col); }).filter(function (s) {
      return s.label || s.plan.length || s.doc.length || s.ba.length || s.golive != null || s.released != null || s.billing || s.score != null || s.status;
    });
    var f = g.first.v;
    var startArr = parseMonths_(f[col.start]), endArr = parseMonths_(f[col.end]);
    projects.push({
      name: g.name, row: g.first.r, resource: parseNumber_(f[col.resource]),
      start: startArr[0] || null, end: endArr[endArr.length - 1] || null,
      total: parseNumber_(f[col.total]), totalIsMin: /min/i.test(text_(f[col.total])), unit: parseUnit_(f[col.total]),
      scheme: col.scheme != null ? text_(f[col.scheme]) : "", siks: siks
    });
  });
  return { projects: projects, skipped: skipped };
}

// ---------------------------------------------------------------- penurunan kartu dashboard

function pickReleased_(done, total, allSiksDone) {
  var M = done.map(function (s) { return s.golive; }).filter(function (x) { return x; });
  var N = done.map(function (s) { return s.released; }).filter(function (x) { return x; });
  function sum(a) { return a.reduce(function (p, c) { return p + c; }, 0); }
  var cand = [];
  if (M.length) { cand.push(M[M.length - 1]); cand.push(sum(M)); }
  if (N.length) { cand.push(N[N.length - 1]); cand.push(sum(N)); }
  var allDone = !!allSiksDone;
  var counts = {}, best = null, bestN = 0, tie = false;
  cand.forEach(function (c) { counts[c] = (counts[c] || 0) + 1; });
  Object.keys(counts).forEach(function (k) {
    var n = counts[k], val = +k;
    if (n < 2) return;
    if (n > bestN || (n === bestN && val > best)) { tie = n === bestN && val !== best; best = val; bestN = n; }
    else if (n === bestN && val !== best) { tie = true; }
  });
  if (best != null) return { value: best, warn: tie ? "Dua nilai sama-sama cocok; dipakai yang terbesar (" + best + ")." : null };
  if (allDone && total != null) return { value: total, warn: "Semua SIK Done; jumlah rilis disamakan dengan total fitur (" + total + ")." };
  if (M.length) return { value: sum(M), warn: "Arti kolom Go-Live/Di Release tidak konsisten; dipakai jumlah Go-Live (" + sum(M) + ")." };
  if (N.length) return { value: sum(N), warn: "Hanya kolom Di Release yang terisi; dipakai jumlahnya (" + sum(N) + ")." };
  return { value: null, warn: null };
}

function labelList_(siks) {
  var prefix = "", nums = [];
  siks.forEach(function (s) {
    var m = s.label.match(/^(.*?)(\d+)\s*$/);
    if (m) { if (!prefix) prefix = m[1].trim(); nums.push(m[2]); }
    else if (s.label) nums.push(s.label);
  });
  return (prefix ? prefix + " " : "") + nums.join(",");
}

function monthsBetween_(a, b) {
  if (!a || !b) return null;
  if (a.d && b.d) {
    var da = new Date(a.y, a.m - 1, a.d), db = new Date(b.y, b.m - 1, b.d);
    return Math.max(1, Math.round((db - da) / 86400000 / 30.4375));
  }
  return Math.max(1, ym_(b) - ym_(a));
}

function worstStatus_(siks) {
  var rank = { "On Track": 1, "At Risk": 2, "Off Track": 3 }, best = null;
  siks.forEach(function (s) { if (s.status && (!best || rank[s.status] > rank[best])) best = s.status; });
  return best;
}

function averageScore_(siks) {
  var v = siks.map(function (s) { return s.score; }).filter(function (x) { return typeof x === "number"; });
  if (!v.length) return null;
  var avg = v.reduce(function (p, c) { return p + c; }, 0) / v.length;
  return Math.round(avg * 1000) / 10;
}

/** Kartu dashboard dari satu project hasil parseBillingGrid_. */
function deriveCard_(p) {
  var warnings = [];
  var done = p.siks.filter(function (s) { return s.done; });
  var todo = p.siks.filter(function (s) { return !s.done; });
  var unit = p.unit || "Fitur";
  var startYm = p.start ? ym_(p.start) : null;
  var endYm = p.end ? ym_(p.end) : null;
  if (!p.start) warnings.push("Starting Period kosong atau tidak terbaca.");
  if (!p.end) warnings.push("End Period kosong atau tidak terbaca; bar biru dan abu-abu tidak digambar.");

  // tanggal SIK yang jelas salah tahun (mis. 01/26 di antara 12/26 dan 02/27) -> peringatan, bukan diperbaiki diam-diam
  var prevYm = null;
  p.siks.forEach(function (s) {
    if (!s.planEnd) return;
    var y = ym_(s.planEnd);
    if (prevYm != null && y < prevYm - 6) warnings.push(s.label + ": rencana " + mmyy_(s.planEnd) + " tampak mundur dari SIK sebelumnya (kemungkinan salah tahun).");
    prevYm = y;
  });

  var released = null, rel = { value: null, warn: null };
  var featureBased = done.some(function (s) { return (s.golive || 0) > 0 || (s.released || 0) > 0; });
  if (featureBased) {
    // "Semua SIK Done" berlaku bila SEMUA baris SIK project (bukan hanya yang berjalan) berstatus Done
    var allSiksDone = p.siks.length > 0 && p.siks.every(function (s) { return s.billing === "done"; });
    rel = pickReleased_(done, p.total, allSiksDone);
    released = rel.value;
    if (rel.warn) warnings.push(rel.warn);
  }
  var remaining = (p.total != null && released != null) ? Math.max(0, p.total - released) : (done.length === 0 && p.total != null ? p.total : null);

  // Posisi bar oranye/merah HANYA dari "Periode Dokumen SIK Release". Bila kosong, tidak ada bar (tidak ditebak).
  var doneMonths = done.map(function (s) { return s.month; }).filter(Boolean).map(ym_);
  var oStart = doneMonths.length ? Math.min.apply(null, doneMonths) : null;
  var oEnd = doneMonths.length ? Math.max.apply(null, doneMonths) : null;
  var noDoc = done.filter(function (s) { return !s.month; });
  if (noDoc.length) {
    warnings.push("Periode Dokumen SIK Release kosong untuk: " + noDoc.map(function (s) { return s.label || ("baris " + s.row); }).join(", ") + "; tidak masuk bar rilis.");
  }

  // Bar abu-abu: mulai sebulan setelah rilis terakhir (atau awal kontrak bila belum ada rilis), berakhir di End Period.
  var gStart = null, gEnd = null;
  if (todo.length && endYm != null) {
    gStart = done.length ? (oEnd != null ? oEnd + 1 : null) : startYm;
    gEnd = endYm;
    if (gStart != null && gStart > gEnd) { gStart = null; gEnd = null; }
    todo.forEach(function (s) {
      if (s.planEnd && ym_(s.planEnd) > endYm) warnings.push(s.label + ": rencana " + mmyy_(s.planEnd) + " melewati End Period (" + mmyy_(fromYm_(endYm)) + ").");
    });
  }

  var n = monthsBetween_(p.start, p.end);
  var bars = { blue: null, orange: null, grey: null, red: null };
  var totalTxt = p.total != null ? (p.totalIsMin ? "Min " : "") + p.total + " " + unit : null;
  if (p.start && endYm != null) {
    bars.blue = {
      text: "Total " + (featureBased || p.total != null ? "Fitur " : "") + "Pekerjaan" + (n ? " " + n + " Bulan" : "") + (totalTxt ? " = " + totalTxt : ""),
      start: mmyy_(p.start), end: mmyy_(fromYm_(endYm))
    };
  }
  if (doneMonths.length) {
    bars.orange = {
      text: featureBased && released != null
        ? "SIK Yang Sudah Rilis = " + released + " " + unit + " (" + labelList_(done) + ")"
        : done.map(function (s) { return s.label + (s.billing === "on progress" ? " (proses)" : " ✓"); }).join(" · "),
      start: mmyy_(fromYm_(oStart)), end: mmyy_(fromYm_(oEnd))
    };
    if (featureBased && released != null) {
      bars.red = { text: "Fitur Yang Sudah Go Live = " + released + " " + unit + " (" + labelList_(done) + ")", start: bars.orange.start, end: bars.orange.end };
    }
  }
  if (todo.length && gStart != null) {
    bars.grey = {
      text: remaining != null && (featureBased || !done.length) && p.total != null
        ? (done.length ? "Sisa fitur yang belum rilis = " : "Belum rilis = ") + remaining + " " + unit
        : "Belum: " + todo.map(function (s) { return s.label; }).join(", "),
      start: mmyy_(fromYm_(gStart)), end: mmyy_(fromYm_(gEnd))
    };
  }

  // Penanda penagihan (BA dicreate): TIDAK memengaruhi bar; disediakan untuk visual tambahan (opsional) di dashboard.
  var billingMarks = p.siks.filter(function (s) { return s.ba.length; }).map(function (s) {
    return { label: s.label, month: mmyy_(s.ba[0]) };
  });

  return {
    name: p.name, resource: p.resource, status: worstStatus_(p.siks), scorePct: averageScore_(p.siks),
    total: p.total, unit: unit, released: released, remaining: remaining,
    start: mmyy_(p.start), end: endYm != null ? mmyy_(fromYm_(endYm)) : null, bars: bars, billingMarks: billingMarks,
    warnings: warnings, siks: p.siks
  };
}

function buildBillingCards_(rows) {
  var parsed = parseBillingGrid_(rows);
  return { cards: parsed.projects.map(deriveCard_), skipped: parsed.skipped };
}

// ---------------------------------------------------------------- pembungkus Google Sheets (membaca saja)

var BILLING_SHEET_NAME = "Project Billing Tracker 2026";

/** Membaca tab Billing menjadi bentuk "rows" di atas. Tidak mengubah apa pun di sheet. */
function readBillingRows_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(BILLING_SHEET_NAME);
  if (!sh) throw new Error("Tab '" + BILLING_SHEET_NAME + "' tidak ditemukan.");
  var lastRow = sh.getLastRow(), lastCol = Math.max(sh.getLastColumn(), 1);
  var values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    rows.push({ r: i + 1, hidden: sh.isRowHiddenByUser(i + 1) || sh.isRowHiddenByFilter(i + 1), v: values[i] });
  }
  return rows;
}
