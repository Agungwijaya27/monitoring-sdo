// Layar masuk, sesi, ganti kata sandi, dan kelola pengguna (admin).
// Pengecekan hak akses yang sebenarnya dilakukan di server (Auth.gs); modul ini hanya mengatur tampilan.

import { BACKEND_MODE, SESSION_KEY, LEGACY_STORAGE_KEYS } from "./config.js";
import { $, escapeHtml } from "./util.js";
import { state, hooks, isAdmin, canEdit } from "./state.js";
import { call } from "./api.js";
import { toast } from "./ui.js";
import { renderAll } from "./render.js";
import { resetBoard, applyBoardRole } from "./kanban.js";
import { setTeamPreviewData } from "./team-preview.js";
import { setDailyPreviewData } from "./daily-preview.js";

let onReady = () => {};

// ---------------------------------------------------------------- penyimpanan sesi (hilang saat tab ditutup)

function readSession() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"); } catch (e) { return null; }
}
function writeSession() {
  try {
    if (state.session) sessionStorage.setItem(SESSION_KEY, JSON.stringify({ token: state.session.token, user: state.session.user }));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch (e) {}
}
function clearLegacyStorage() {
  try { LEGACY_STORAGE_KEYS.forEach(k => localStorage.removeItem(k)); } catch (e) {}
}

// ---------------------------------------------------------------- tampilan

const show = (id, on) => { const el = $(id); el.classList.toggle("hidden", !on); el.classList.toggle("flex", on); };
const setText = (id, msg) => { const el = $(id); el.textContent = msg || ""; el.classList.toggle("hidden", !msg); };

const initials = text => {
  const parts = String(text || "?").replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0] || "?")[0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
};

/** Mengisi kartu akun di sidebar dan menyesuaikan menu/tombol dengan peran. Dipanggil juga saat keluar (mengosongkan). */
function applyRoleUI() {
  const u = state.session && state.session.user;
  $("userLabel").textContent = u ? u.nama : "";
  $("userEmail").textContent = u ? u.email : "";
  $("userRole").textContent = u ? u.role : "";
  $("userRole").classList.toggle("hidden", !u);
  $("userAvatar").textContent = u ? initials(u.nama || u.email) : "?";
  $("userCard").title = u ? `${u.nama} (${u.email}) · ${u.role}` : "";
  $("btnUsers").classList.toggle("hidden", !isAdmin());
  $("btnAdd").classList.toggle("hidden", !canEdit());
  applyBoardRole();
}

function showLogin(message) {
  show("pwOverlay", false);
  show("usersModal", false);
  applyRoleUI();
  $("editModal").classList.add("hidden");
  $("editModal").classList.remove("flex");
  state.modal.open = false;
  setText("loginError", message);
  $("loginPassword").value = "";
  show("loginOverlay", true);
  setTimeout(() => ($("loginEmail").value ? $("loginPassword") : $("loginEmail")).focus(), 30);
}

/** Mengakhiri sesi di browser ini dan membersihkan semua data dari layar dan memori. */
export function endSession(message) {
  state.session = null;
  state.projects = [];
  state.previewProjects = [];
  setTeamPreviewData({});
  setDailyPreviewData({});
  writeSession();
  resetBoard();
  renderAll();
  showLogin(message);
}

function enterApp() {
  show("loginOverlay", false);
  applyRoleUI();
  renderAll();
  onReady();
}

function openPasswordForm(forced) {
  $("pwForm").reset();
  setText("pwError", "");
  $("pwTitle").textContent = forced ? "Wajib ganti kata sandi" : "Ganti kata sandi";
  $("pwNote").textContent = forced
    ? "Anda masuk dengan kata sandi sementara. Buat kata sandi baru yang hanya Anda yang tahu, lalu lanjutkan."
    : "Masukkan kata sandi saat ini, lalu kata sandi baru.";
  $("pwCancel").classList.toggle("hidden", forced);
  $("pwLogoutForced").classList.toggle("hidden", !forced);
  $("pwOverlay").dataset.forced = forced ? "1" : "";
  show("pwOverlay", true);
  setTimeout(() => $("pwCurrent").focus(), 30);
}

// ---------------------------------------------------------------- alur masuk dan keluar

async function handleLogin(e) {
  e.preventDefault();
  const btn = $("btnLogin");
  btn.disabled = true; btn.textContent = "Memeriksa...";
  setText("loginError", "");
  try {
    const r = await call("login", { email: $("loginEmail").value, password: $("loginPassword").value });
    state.session = { token: r.token, user: r.user, mustChange: !!r.mustChange };
    writeSession();
    $("loginPassword").value = "";
    if (r.mustChange) { show("loginOverlay", false); applyRoleUI(); openPasswordForm(true); }
    else enterApp();
  } catch (err) {
    setText("loginError", err.message);
    $("loginPassword").value = "";
    $("loginPassword").focus();
  } finally {
    btn.disabled = false; btn.textContent = "Masuk";
  }
}

async function handleLogout() {
  try { await call("logout"); } catch (e) { /* tetap keluar di sisi browser */ }
  endSession();
}

async function handlePasswordSave(e) {
  e.preventDefault();
  const next = $("pwNext").value;
  if (next !== $("pwConfirm").value) { setText("pwError", "Kata sandi baru dan pengulangannya tidak sama."); return; }
  const btn = $("btnPwSave");
  btn.disabled = true;
  setText("pwError", "");
  try {
    const forced = $("pwOverlay").dataset.forced === "1";
    const r = await call("ganti_password", { current: $("pwCurrent").value, next });
    state.session = { token: r.token, user: r.user, mustChange: false };
    writeSession();
    show("pwOverlay", false);
    toast("✓ Kata sandi diganti");
    if (forced) enterApp();
  } catch (err) {
    setText("pwError", err.message);
  } finally {
    btn.disabled = false;
  }
}

// ---------------------------------------------------------------- kelola pengguna (admin)

const fmtTime = iso => { if (!iso) return "-"; const d = new Date(iso); return isNaN(d) ? "-" : d.toLocaleString("id-ID"); };

function usersNotice(msg, type = "ok") {
  const el = $("usersNotice");
  if (!msg) { el.classList.add("hidden"); return; }
  el.className = "p-3 rounded-lg border text-xs font-semibold " + (type === "err" ? "bg-red-50 border-red-300 text-red-800" : "bg-emerald-50 border-emerald-300 text-emerald-800");
  el.textContent = msg;
}

function showTemp(email, pw) {
  $("tempFor").textContent = email;
  $("tempValue").textContent = pw;
  $("usersTempBox").classList.remove("hidden");
}

function renderUsers(users) {
  const me = state.session.user.email;
  const rows = users.map(u => {
    const self = u.email === me;
    const roleSel = ["viewer", "editor", "admin"].map(r => `<option value="${r}" ${r === u.role ? "selected" : ""}>${r}</option>`).join("");
    return `<tr class="border-t border-slate-100 ${u.aktif ? "" : "opacity-60"}">
      <td class="py-2 pr-3 font-semibold text-slate-800">${escapeHtml(u.email)}${self ? ' <span class="text-[10px] text-blue-700">(Anda)</span>' : ""}</td>
      <td class="py-2 pr-3">${escapeHtml(u.nama)}</td>
      <td class="py-2 pr-3"><select data-act="role" data-email="${escapeHtml(u.email)}" class="border border-slate-300 rounded px-1.5 py-1 bg-white" ${self ? "disabled" : ""}>${roleSel}</select></td>
      <td class="py-2 pr-3">${u.aktif ? '<span class="text-emerald-700 font-semibold">Aktif</span>' : '<span class="text-red-700 font-semibold">Nonaktif</span>'}${u.mustChange ? ' <span class="text-[10px] text-amber-700">(belum ganti sandi)</span>' : ""}</td>
      <td class="py-2 pr-3 text-slate-500">${escapeHtml(fmtTime(u.loginTerakhir))}</td>
      <td class="py-2 whitespace-nowrap">
        <button type="button" data-act="reset" data-email="${escapeHtml(u.email)}" class="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 font-semibold">Reset sandi</button>
        <button type="button" data-act="toggle" data-email="${escapeHtml(u.email)}" data-aktif="${u.aktif ? "1" : ""}" class="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 font-semibold" ${self ? "disabled" : ""}>${u.aktif ? "Nonaktifkan" : "Aktifkan"}</button>
      </td></tr>`;
  }).join("");
  $("usersTable").innerHTML = `<table class="w-full text-left"><thead class="text-slate-500"><tr><th class="pb-1 pr-3">Email</th><th class="pb-1 pr-3">Nama</th><th class="pb-1 pr-3">Peran</th><th class="pb-1 pr-3">Status</th><th class="pb-1 pr-3">Login terakhir</th><th class="pb-1">Aksi</th></tr></thead><tbody>${rows}</tbody></table>`;
}

async function refreshUsers() {
  try { renderUsers((await call("users_list")).users); } catch (err) { usersNotice(err.message, "err"); }
}

async function openUsers() {
  usersNotice(null);
  $("usersTempBox").classList.add("hidden");
  $("userAddForm").reset();
  show("usersModal", true);
  await refreshUsers();
}

async function handleUserAdd(e) {
  e.preventDefault();
  usersNotice(null);
  try {
    const r = await call("users_create", { email: $("uaEmail").value, nama: $("uaNama").value, role: $("uaRole").value });
    $("userAddForm").reset();
    showTemp(r.user.email, r.tempPassword);
    usersNotice(`Akun ${r.user.email} dibuat.`);
    await refreshUsers();
  } catch (err) { usersNotice(err.message, "err"); }
}

async function handleUsersTableClick(e) {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const email = btn.dataset.email;
  usersNotice(null);
  try {
    if (btn.dataset.act === "reset") {
      if (!confirm(`Reset kata sandi ${email}? Semua sesi akun itu akan keluar dan kata sandi lamanya tidak berlaku lagi.`)) return;
      const r = await call("users_reset", { email });
      showTemp(email, r.tempPassword);
      usersNotice(`Kata sandi ${email} direset.`);
    } else if (btn.dataset.act === "toggle") {
      const to = !btn.dataset.aktif;
      if (!to && !confirm(`Nonaktifkan ${email}? Akun itu langsung keluar dan tidak bisa masuk lagi.`)) return;
      await call("users_update", { email, aktif: to });
      usersNotice(`${email} ${to ? "diaktifkan" : "dinonaktifkan"}.`);
    }
    await refreshUsers();
  } catch (err) { usersNotice(err.message, "err"); await refreshUsers(); }
}

async function handleUsersTableChange(e) {
  const sel = e.target.closest("select[data-act='role']");
  if (!sel) return;
  usersNotice(null);
  try {
    await call("users_update", { email: sel.dataset.email, role: sel.value });
    usersNotice(`Peran ${sel.dataset.email} diubah menjadi ${sel.value}. Sesi lama akun itu keluar.`);
  } catch (err) { usersNotice(err.message, "err"); }
  await refreshUsers();
}

// ---------------------------------------------------------------- inisialisasi

/** onReadyCallback dipanggil setiap kali pengguna siap memakai aplikasi (setelah masuk atau sesi dipulihkan). */
export async function initAuth(onReadyCallback) {
  onReady = onReadyCallback;
  clearLegacyStorage();
  hooks.onAuthLost = message => endSession(message || "Sesi berakhir. Silakan masuk lagi.");

  if (BACKEND_MODE === "mock") {
    const hint = $("loginHint");
    hint.classList.remove("hidden");
    hint.innerHTML = "<b>Mode uji lokal.</b> Akun uji: admin@dev.local / Dev-Admin-2026 · editor@dev.local / Dev-Editor-2026 · viewer@dev.local / Dev-Viewer-2026";
  }

  $("loginForm").addEventListener("submit", handleLogin);
  $("btnLogout").addEventListener("click", handleLogout);
  $("btnPw").addEventListener("click", () => openPasswordForm(false));
  $("pwForm").addEventListener("submit", handlePasswordSave);
  $("pwCancel").addEventListener("click", () => show("pwOverlay", false));
  $("pwLogoutForced").addEventListener("click", handleLogout);
  $("btnUsers").addEventListener("click", openUsers);
  $("usersClose").addEventListener("click", () => { show("usersModal", false); $("usersTempBox").classList.add("hidden"); });
  $("userAddForm").addEventListener("submit", handleUserAdd);
  $("usersTable").addEventListener("click", handleUsersTableClick);
  $("usersTable").addEventListener("change", handleUsersTableChange);
  $("tempCopy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("tempValue").textContent); toast("✓ Tersalin"); } catch (e) { toast("Salin manual: blok teksnya lalu Ctrl+C", "warn"); }
  });

  // pulihkan sesi bila tab ini masih punya token
  const saved = readSession();
  if (!saved || !saved.token) { showLogin(); return; }
  state.session = { token: saved.token, user: saved.user, mustChange: false };
  try {
    const me = await call("me");
    state.session = { token: saved.token, user: me.user, mustChange: !!me.mustChange };
    writeSession();
    if (me.mustChange) { applyRoleUI(); openPasswordForm(true); } else enterApp();
  } catch (err) {
    if (state.session) endSession(err.code === "auth" ? "Sesi berakhir. Silakan masuk lagi." : err.message);
  }
}
