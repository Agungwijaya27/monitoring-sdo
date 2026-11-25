// Fungsi bantu umum (tanpa state), dipakai semua modul.

export const $ = id => document.getElementById(id);

export function escapeHtml(v) {
  return String(v == null ? "" : v)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function safeStorageGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
export function safeStorageSet(key, val) { try { localStorage.setItem(key, val); } catch (e) {} }

export function nowStr() {
  return new Date().toLocaleString("id-ID");
}

export function timeStr() {
  return new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

// "1/26", "01/2026", " 01/26 " -> "01/26". Mengembalikan null jika tidak valid.
export function normalizeMonth(v) {
  const s = String(v || "").trim();
  const m = s.match(/^(\d{1,2})\s*[\/\-.]\s*(\d{2}|\d{4})$/);
  if (!m) return null;
  const mm = parseInt(m[1], 10);
  if (mm < 1 || mm > 12) return null;
  const yy = m[2].length === 4 ? m[2].slice(2) : m[2];
  return String(mm).padStart(2, "0") + "/" + yy;
}

export function monthToNum(m) {
  const n = normalizeMonth(m);
  if (!n) return null;
  const [mm, yy] = n.split("/").map(x => parseInt(x, 10));
  return yy * 12 + (mm - 1);
}

export function generateMonthsRange(startStr, endStr) {
  const st = monthToNum(startStr) ?? monthToNum("12/25");
  const en = monthToNum(endStr) ?? st;
  const list = [];
  for (let n = st; n <= en && list.length < 120; n++) {
    const yy = Math.floor(n / 12), mm = (n % 12) + 1;
    list.push(String(mm).padStart(2, "0") + "/" + String(yy).padStart(2, "0"));
  }
  return list;
}

// Google Sheets bisa mengubah "100%" menjadi angka 1 (dan "40%" menjadi 0.4). Kembalikan ke persen.
export function normalizeScore(v) {
  const s = String(v == null ? "" : v).trim();
  if (/^(0(\.\d+)?|1(\.0+)?|\.\d+)$/.test(s)) {
    return (Math.round(parseFloat(s) * 1000) / 10) + "%";
  }
  return s;
}

export function isBlank(text) {
  return !text || String(text).trim() === "" || String(text).trim() === "-";
}
