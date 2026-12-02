// Komunikasi dengan Google Apps Script (versi 3, wajib login). Semua permintaan memakai POST dengan token sesi,
// termasuk membaca data, supaya token tidak muncul di alamat (URL) maupun log.

import { APPS_SCRIPT_URL } from "./config.js";
import { state, hooks, normalizeProject } from "./state.js";
import { setBadge, refreshIdleBadge } from "./ui.js";

export class ApiError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/** Memanggil satu aksi backend. Melempar ApiError bila gagal. Sesi yang tidak berlaku memicu hooks.onAuthLost. */
export async function call(action, payload = {}) {
  const body = { action, ...payload };
  if (state.session && action !== "login") body.token = state.session.token;
  let res;
  try {
    res = await fetch(APPS_SCRIPT_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
  } catch (e) {
    throw new ApiError("network", "Tidak bisa terhubung ke server. Periksa koneksi internet.");
  }
  if (!res.ok) throw new ApiError("network", "Server menjawab dengan galat HTTP " + res.status);
  let data;
  try { data = await res.json(); } catch (e) { throw new ApiError("server", "Jawaban server tidak dapat dibaca."); }
  if (data.status !== "ok") {
    const err = new ApiError(data.code || "server", data.message || "Permintaan gagal");
    if (err.code === "auth" && action !== "login" && state.session) hooks.onAuthLost(err.message);
    throw err;
  }
  return data;
}

export const toProjects = data => (data.projects || []).map(normalizeProject).filter(p => p.id);

export async function fetchServer() {
  return toProjects(await call("list"));
}

export async function pull() {
  if (!state.session || state.session.mustChange) return;
  if (state.pendingWrites > 0) return;          // jangan tarik saat sedang menulis — hasilnya bisa setengah jadi
  const seq = ++state.pullSeq;
  const gen = state.writeGen;
  try {
    const list = await fetchServer();
    // Abaikan respons yang sudah basi (ada pull lebih baru, atau ada penulisan sejak pull ini dimulai)
    if (seq !== state.pullSeq || gen !== state.writeGen || state.pendingWrites > 0 || !state.session) return;
    state.lastSyncOk = true;
    applyServerList(list);
    refreshIdleBadge();
  } catch (err) {
    if (seq !== state.pullSeq || err.code === "auth") return;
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
  hooks.afterApply(changedIds, sameOrder);
}

// Terapkan satu operasi ke sebuah daftar project (untuk tampilan instan sebelum server menjawab)
export function applyOp(list, op) {
  const out = list.map(p => ({ ...p }));
  if (op.action === "delete") return out.filter(p => p.id !== op.id);
  const idx = out.findIndex(p => p.id === op.id);
  if (idx >= 0) Object.assign(out[idx], op.changes);
  else out.push(normalizeProject({ ...(op.project || {}), ...op.changes, id: op.id }));
  return out;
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
  // Nama pengubah dan waktu diisi server dari akun yang login; yang dikirim hanya isi project.
  const payload = op.action === "delete" ? { id: op.id } : { id: op.id, changes: op.serverChanges || op.changes, project: op.project };
  const data = await call(op.action, payload);
  state.lastSyncOk = true;
  applyServerList(toProjects(data));
}
