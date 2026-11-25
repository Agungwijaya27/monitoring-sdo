// Komunikasi dengan Google Apps Script: baca, antrean tulis berurutan, dan mode kompatibilitas
// untuk Apps Script versi lama (hanya mengenal "saveAll").

import { APPS_SCRIPT_URL } from "./config.js";
import { state, hooks, normalizeProject, saveCache } from "./state.js";
import { setBadge, refreshIdleBadge } from "./ui.js";

export async function fetchServer() {
  const res = await fetch(APPS_SCRIPT_URL + "?t=" + Date.now(), { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const data = await res.json();
  if (!data || !Array.isArray(data.projects)) throw new Error("Format data dari Google Sheets tidak valid");
  if (data.status && data.status !== "ok") throw new Error(data.message || "Google Sheets mengembalikan error");
  state.serverVersion = Number(data.version) >= 2 ? 2 : 1;
  return data.projects.map(normalizeProject).filter(p => p.id);
}

export async function pull() {
  if (state.pendingWrites > 0) return;          // jangan tarik saat sedang menulis — hasilnya bisa setengah jadi
  const seq = ++state.pullSeq;
  const gen = state.writeGen;
  try {
    const list = await fetchServer();
    // Abaikan respons yang sudah basi (ada pull lebih baru, atau ada penulisan sejak pull ini dimulai)
    if (seq !== state.pullSeq || gen !== state.writeGen || state.pendingWrites > 0) return;
    state.lastSyncOk = true;
    applyServerList(list);
    refreshIdleBadge();
  } catch (err) {
    if (seq !== state.pullSeq) return;
    state.lastSyncOk = false;
    console.warn("Pull gagal:", err);
    if (state.pendingWrites === 0) setBadge("🔴 Gagal terhubung ke Google Sheets — menampilkan data terakhir", "red");
  }
}

export function applyServerList(list) {
  const changedIds = new Set();
  const oldById = new Map(state.projects.map(p => [p.id, JSON.stringify(p)]));
  list.forEach(p => { if (oldById.get(p.id) !== JSON.stringify(p)) changedIds.add(p.id); });
  const sameOrder = state.projects.length === list.length && state.projects.every((p, i) => p.id === list[i].id);

  state.projects = list;
  saveCache();
  hooks.afterApply(changedIds, sameOrder);
}

// Terapkan satu operasi ke sebuah daftar project (dipakai untuk tampilan instan & mode kompatibilitas)
export function applyOp(list, op) {
  const out = list.map(p => ({ ...p }));
  if (op.action === "delete") return out.filter(p => p.id !== op.id);
  const idx = out.findIndex(p => p.id === op.id);
  if (idx >= 0) Object.assign(out[idx], op.changes);
  else out.push(normalizeProject({ ...(op.project || {}), ...op.changes, id: op.id }));
  return out;
}

export function opApplied(list, op) {
  const p = list.find(x => x.id === op.id);
  if (op.action === "delete") return !p;
  if (!p) return false;
  return Object.keys(op.changes).every(k => String(p[k] ?? "") === String(op.changes[k] ?? ""));
}

// Semua penulisan dijalankan berurutan (antrean), tidak pernah paralel
export function enqueueWrite(op) {
  state.pendingWrites++;
  state.writeGen++;
  setBadge("⏳ Menyimpan ke Google Sheets...", "blue");
  const job = state.writeChain.then(() => runWrite(op));
  state.writeChain = job.catch(() => {});
  return job.finally(() => {
    state.pendingWrites--;
    state.writeGen++;
    refreshIdleBadge();
  });
}

async function runWrite(op) {
  if (state.serverVersion >= 2) {
    // Apps Script baru: hanya mengirim perubahan 1 project, diproses atomik di server (LockService)
    const res = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(op)
    });
    const data = await res.json();
    if (!data || data.status !== "ok") throw new Error((data && data.message) || "Gagal menyimpan");
    if (Array.isArray(data.projects)) applyServerList(data.projects.map(normalizeProject).filter(p => p.id));
    state.lastSyncOk = true;
    return;
  }

  // Mode kompatibilitas (Apps Script lama hanya kenal "saveAll"):
  // ambil data TERBARU dulu, terapkan hanya perubahan kita, lalu simpan, lalu verifikasi.
  const latest = await fetchServer();
  if (state.serverVersion >= 2) return runWrite(op); // ternyata server sudah versi baru
  const merged = applyOp(latest, op);
  await fetch(APPS_SCRIPT_URL, {
    method: "POST",
    mode: "no-cors",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action: "saveAll", projects: merged })
  });
  const after = await fetchServer();
  if (!opApplied(after, op)) {
    applyServerList(after);
    throw new Error("Perubahan tidak tercatat di Google Sheets (kemungkinan bentrok dengan pengguna lain). Silakan coba lagi.");
  }
  state.lastSyncOk = true;
  applyServerList(after);
}
