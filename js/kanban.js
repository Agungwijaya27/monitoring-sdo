// Papan kanban aktivitas PM: kolom, kartu, seret-lepas, filter, dan form kartu.
// Data disimpan di tab "Aktivitas PM" lewat backend (aksi board, task_upsert, task_delete). Server yang menentukan
// pembuat, pengubah, dan waktu; yang dikirim klien hanya kolom yang berubah.

import { $, escapeHtml, timeStr } from "./util.js";
import { state, canEdit, isAdmin } from "./state.js";
import { call, applyServerList, toProjects } from "./api.js";
import { toast } from "./ui.js";
import { selectedProjectId, inProjectScope, projectHref, projectOptions } from "./project-scope.js";
import { taskVisitId, visitHref, visitTaskDraft, keepVisitReference } from "./activity-links.js";

export const COLUMNS = [
  { key: "todo", label: "Rencana", dot: "bg-slate-400" },
  { key: "doing", label: "Dikerjakan", dot: "bg-blue-500" },
  { key: "waiting", label: "Menunggu", dot: "bg-amber-400" },
  { key: "done", label: "Selesai", dot: "bg-emerald-500" }
];
const PRIORITY = {
  high: { label: "Tinggi", edge: "border-l-red-500" },
  medium: { label: "Sedang", edge: "border-l-amber-400" },
  low: { label: "Rendah", edge: "border-l-slate-300" }
};
const ORDER_STEP = 1000;
let onTasksChanged = () => {};
let openingVisitTask = false;

const kb = {
  tasks: [], directory: [], loaded: false,
  seq: 0, pending: 0, chain: Promise.resolve(),
  q: "", project: "", assignee: "", mine: false,
  dragId: null, form: null, filterSig: ""
};

// ---------------------------------------------------------------- data

const normalizeTask = r => ({
  id: String(r.id || "").trim(),
  title: String(r.title || ""),
  description: String(r.description || ""),
  projectId: String(r.projectId || ""),
  assignee: String(r.assignee || "").toLowerCase(),
  status: COLUMNS.some(c => c.key === r.status) ? r.status : "todo",
  priority: PRIORITY[r.priority] ? r.priority : "medium",
  due: /^\d{4}-\d{2}-\d{2}$/.test(r.due || "") ? r.due : "",
  order: Number(r.order) || 0,
  createdBy: String(r.createdBy || ""), createdAt: String(r.createdAt || ""),
  updatedBy: String(r.updatedBy || ""), updatedAt: String(r.updatedAt || "")
});

const me = () => (state.session && state.session.user.email) || "";

function projectName(id) {
  if (!id) return "";
  const p = projectOptions().find(x => x.id === id);
  return p ? p.name : "(project dihapus)";
}
function dirName(email) {
  if (!email) return "";
  const d = kb.directory.find(x => x.email === email);
  return d ? d.nama : email.split("@")[0];
}
const initialsOf = text => {
  const parts = String(text || "?").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0] || "?")[0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
};
function todayStr() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function fmtDue(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
}

function setBoardBadge(text, color) {
  const styles = {
    emerald: "bg-emerald-100 text-emerald-800 border-emerald-300", blue: "bg-blue-100 text-blue-800 border-blue-300",
    red: "bg-red-100 text-red-800 border-red-300"
  };
  const el = $("boardBadge");
  el.className = "text-[11px] font-semibold px-2.5 py-0.5 rounded-full border " + (styles[color] || styles.emerald);
  el.textContent = text;
}

// ---------------------------------------------------------------- memuat dan menyimpan

export async function pullBoard() {
  if (!state.session || state.session.mustChange) return;
  if (kb.pending > 0) return;                       // jangan menimpa perubahan yang sedang dikirim
  const seq = ++kb.seq;
  try {
    const d = await call("board");
    if (seq !== kb.seq || kb.pending > 0 || !state.session) return;
    applyServerList(toProjects(d));                 // sekalian menyegarkan data dashboard (nama project)
    kb.directory = d.directory || [];
    kb.tasks = (d.tasks || []).map(normalizeTask).filter(t => t.id);
    kb.loaded = true;
    onTasksChanged(kb.tasks);
    populateFilters();
    renderBoard();
    setBoardBadge("🟢 Tersinkron · " + timeStr(), "emerald");
  } catch (err) {
    if (seq !== kb.seq || err.code === "auth") return;
    console.warn("Gagal memuat papan:", err);
    setBoardBadge("🔴 Gagal memuat papan — " + err.message, "red");
  }
}

/** Semua penulisan papan berjalan berurutan; hasil terakhir dari server dipakai bila tidak ada yang tertunda. */
function write(action, payload) {
  kb.pending++;
  const job = kb.chain.then(() => call(action, payload));
  kb.chain = job.catch(() => {});
  return job.finally(() => { kb.pending--; }).then(res => { applyTasks(res.tasks); return res; });
}
function applyTasks(list) {
  if (kb.pending > 0) return;
  kb.tasks = (list || []).map(normalizeTask).filter(t => t.id);
  onTasksChanged(kb.tasks);
  renderBoard();
}

export function resetBoard() {
  kb.tasks = []; kb.directory = []; kb.loaded = false; kb.q = ""; kb.project = ""; kb.assignee = ""; kb.mine = false; kb.filterSig = "";
  kb.seq++; kb.form = null;
  $("taskSource").textContent = "";
  $("taskSource").classList.add("hidden");
  onTasksChanged([]);
  if ($("kbSearch")) { $("kbSearch").value = ""; $("kbMine").checked = false; }
  $("taskModal").classList.add("hidden"); $("taskModal").classList.remove("flex");
  renderBoard();
}

// ---------------------------------------------------------------- filter

function populateFilters() {
  const options = projectOptions();
  const sig = JSON.stringify([options.map(p => [p.id, p.name]), kb.directory.map(d => [d.email, d.nama])]);
  if (sig === kb.filterSig) return;                 // jangan menutup dropdown yang sedang dibuka bila pilihan tidak berubah
  kb.filterSig = sig;
  const pSel = $("kbProject"), aSel = $("kbAssignee");
  pSel.innerHTML = `<option value="">Semua project</option>` + options.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("");
  aSel.innerHTML = `<option value="">Semua PIC</option><option value="__none">Belum ada PIC</option>` +
    kb.directory.map(d => `<option value="${escapeHtml(d.email)}">${escapeHtml(d.nama)}</option>`).join("");
  pSel.value = selectedProjectId() || kb.project; aSel.value = kb.assignee;
  kb.project = pSel.value; kb.assignee = aSel.value;
}

function visibleTasks() {
  const q = kb.q.trim().toLowerCase();
  return kb.tasks.filter(t => {
    if (!inProjectScope(t.projectId)) return false;
    if (kb.project && t.projectId !== kb.project) return false;
    if (kb.assignee === "__none") { if (t.assignee) return false; }
    else if (kb.assignee && t.assignee !== kb.assignee) return false;
    if (kb.mine && t.assignee !== me()) return false;
    if (q && !(`${t.title} ${t.description} ${projectName(t.projectId)} ${dirName(t.assignee)}`).toLowerCase().includes(q)) return false;
    return true;
  });
}

// ---------------------------------------------------------------- tampilan

function dueChip(t) {
  if (!t.due) return "";
  const label = fmtDue(t.due), today = todayStr();
  if (t.status !== "done" && t.due < today) return `<span class="kb-chip bg-red-50 text-red-700 border-red-200">⚠ Terlambat · ${label}</span>`;
  if (t.status !== "done" && t.due === today) return `<span class="kb-chip bg-amber-50 text-amber-800 border-amber-200">Hari ini</span>`;
  return `<span class="kb-chip bg-slate-50 text-slate-600 border-slate-200">📅 ${label}</span>`;
}

function cardHTML(t) {
  const proj = projectName(t.projectId);
  const who = dirName(t.assignee);
  const editable = canEdit();
  return `<div class="kb-card bg-white rounded-lg border border-slate-200 border-l-4 ${PRIORITY[t.priority].edge} shadow-sm p-2.5 ${editable ? "cursor-grab" : "cursor-pointer"}" draggable="${editable}" data-task-id="${escapeHtml(t.id)}" title="Prioritas ${PRIORITY[t.priority].label}">
    <div class="text-[13px] font-bold text-slate-900 leading-snug break-words">${escapeHtml(t.title)}</div>
    ${proj ? `<div class="mt-1"><span class="kb-chip max-w-full truncate bg-indigo-50 text-indigo-800 border-indigo-200">📁 ${escapeHtml(proj)}</span></div>` : ""}
    ${t.description ? `<p class="kb-clamp mt-1 text-[11px] text-slate-500">${escapeHtml(t.description)}</p>` : ""}
    ${taskVisitId(t) ? `<a class="task-visit-link" data-visit-source href="${escapeHtml(visitHref({ id: taskVisitId(t), projectId: t.projectId }))}">Lihat pertemuan sumber</a>` : ""}
    <div class="mt-2 flex items-center justify-between gap-2 text-[11px]">
      <span>${dueChip(t)}</span>
      ${who
        ? `<span class="inline-flex items-center gap-1 min-w-0" title="${escapeHtml(t.assignee)}"><span class="w-5 h-5 rounded-full text-white text-[9px] font-bold inline-flex items-center justify-center shrink-0" style="background:var(--brand-navy)">${escapeHtml(initialsOf(who))}</span><span class="truncate text-slate-600">${escapeHtml(who)}</span></span>`
        : `<span class="text-slate-400">Belum ada PIC</span>`}
    </div>
  </div>`;
}

export function renderBoard() {
  const root = $("kbBoard");
  if (!state.session) { root.innerHTML = ""; $("boardSummary").innerHTML = ""; return; }
  if (!kb.loaded) { root.innerHTML = `<div class="col-span-full text-xs text-slate-500 p-4">Memuat papan...</div>`; return; }
  const unavailable = Boolean(selectedProjectId()) && !projectOptions().some(p => p.id === selectedProjectId());
  $("kbAdd").disabled = unavailable;
  $("kbAdd").title = unavailable ? "Penambahan aktivitas untuk project ini belum tersedia" : "Tambah aktivitas";
  const visible = visibleTasks();
  $("boardSummary").innerHTML = COLUMNS.map(col => `<div class="app-summary-card"><div class="app-summary-label"><span class="w-2 h-2 rounded-full ${col.dot}"></span>${col.label}</div><strong>${visible.filter(t => t.status === col.key).length}</strong><span class="app-summary-hint">Aktivitas ${col.label.toLowerCase()}</span></div>`).join("");
  const editable = canEdit();
  const byProject = new Map();
  visible.forEach(t => {
    if (!byProject.has(t.projectId)) byProject.set(t.projectId, []);
    byProject.get(t.projectId).push(t);
  });
  // Project terpilih tetap ditampilkan saat kosong agar aktivitas pertama bisa ditambahkan.
  const selected = selectedProjectId() || kb.project;
  if (selected && !byProject.has(selected)) byProject.set(selected, []);
  const projectIds = [
    ...state.projects.filter(p => byProject.has(p.id)).map(p => p.id),
    ...[...byProject.keys()].filter(id => !state.projects.some(p => p.id === id))
  ];
  if (!projectIds.length) {
    root.innerHTML = `<div class="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">Tidak ada aktivitas yang sesuai. Pilih project atau tambahkan aktivitas baru.</div>`;
    return;
  }
  root.innerHTML = projectIds.map(projectId => {
    const tasks = byProject.get(projectId);
    const name = projectName(projectId) || "Tanpa project";
    const addable = editable && (!projectId || projectOptions().some(p => p.id === projectId));
    const done = tasks.filter(t => t.status === "done").length;
    const columns = COLUMNS.map(col => {
      const items = tasks.filter(t => t.status === col.key).sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
      return `<div class="kb-col rounded-xl bg-slate-200/60 border border-slate-200" data-col="${col.key}">
      <div class="px-3 py-2.5 flex items-center justify-between">
        <div class="flex items-center gap-2 font-bold text-sm text-slate-700"><span class="w-2.5 h-2.5 rounded-full ${col.dot}"></span>${col.label}<span class="text-[11px] font-semibold text-slate-500 bg-white/70 rounded-full px-2">${items.length}</span></div>
        ${addable ? `<button type="button" data-add-status="${col.key}" data-project-id="${escapeHtml(projectId)}" class="w-6 h-6 rounded-md text-slate-500 hover:bg-white hover:text-slate-900 font-bold leading-none" title="Tambah aktivitas ${escapeHtml(name)} di kolom ${col.label}">+</button>` : ""}
      </div>
      <div class="kb-col-body p-2 space-y-2 min-h-[5rem]" data-col-body="${col.key}" data-project-id="${escapeHtml(projectId)}">
        ${items.map(cardHTML).join("") || `<div class="kb-empty text-center text-[11px] text-slate-400 py-5">Tidak ada aktivitas</div>`}
      </div>
    </div>`;
    }).join("");
    return `<section class="kb-project rounded-2xl border border-slate-200 bg-white p-3 md:p-4 shadow-sm" data-project-id="${escapeHtml(projectId)}" aria-label="${escapeHtml(name)}">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div class="flex items-center gap-2 min-w-0">
          <span class="w-1 h-6 rounded-full bg-indigo-500 shrink-0"></span>
          <h2 class="font-bold text-sm md:text-base text-slate-900 break-words">${escapeHtml(name)}</h2>
          <span class="shrink-0 text-[11px] font-semibold text-slate-600 bg-slate-100 rounded-full px-2 py-0.5">${tasks.length} aktivitas</span>
        </div>
        <span class="text-xs text-slate-500">${done} dari ${tasks.length} selesai</span>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-start">${columns}</div>
    </section>`;
  }).join("");
}

// ---------------------------------------------------------------- seret dan lepas

function dropTarget(body, y) {
  const cards = [...body.querySelectorAll(".kb-card")].filter(c => c.dataset.taskId !== kb.dragId);
  let after = null, best = -Infinity;
  cards.forEach(c => {
    const box = c.getBoundingClientRect();
    const offset = y - (box.top + box.height / 2);
    if (offset < 0 && offset > best) { best = offset; after = c; }
  });
  return { cards, after };
}

function clearDragUI() {
  document.querySelectorAll(".kb-placeholder").forEach(el => el.remove());
  document.querySelectorAll(".kb-col.kb-over").forEach(el => el.classList.remove("kb-over"));
  document.querySelectorAll(".kb-card.opacity-40").forEach(el => el.classList.remove("opacity-40"));
}

function orderFor(cards, after) {
  const idx = after ? cards.indexOf(after) : cards.length;
  const order = el => (el ? Number(kb.tasks.find(t => t.id === el.dataset.taskId).order) || 0 : null);
  const prev = order(cards[idx - 1]), next = order(cards[idx]);
  if (prev === null && next === null) return ORDER_STEP;
  if (prev === null) return next - ORDER_STEP;
  if (next === null) return prev + ORDER_STEP;
  return (prev + next) / 2;
}

function moveTask(id, status, order) {
  const t = kb.tasks.find(x => x.id === id);
  if (!t || (t.status === status && t.order === order)) return;
  t.status = status; t.order = order;
  renderBoard();                                    // tampil langsung, lalu disimpan
  write("task_upsert", { id, changes: { status, order } }).catch(err => {
    toast("Gagal memindahkan kartu: " + err.message, "err");
    pullBoard();
  });
}

function onDragStart(e) {
  const card = e.target.closest(".kb-card");
  if (!card || !canEdit()) { e.preventDefault(); return; }
  kb.dragId = card.dataset.taskId;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", kb.dragId);
  setTimeout(() => card.classList.add("opacity-40"), 0);
}

function onDragOver(e) {
  const body = e.target.closest(".kb-col-body");
  if (!body || !kb.dragId) return;
  const task = kb.tasks.find(t => t.id === kb.dragId);
  if (!task || task.projectId !== body.dataset.projectId) {
    e.dataTransfer.dropEffect = "none";
    clearDragUI();
    return;
  }
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  document.querySelectorAll(".kb-col.kb-over").forEach(el => { if (el !== body.parentElement) el.classList.remove("kb-over"); });
  body.parentElement.classList.add("kb-over");
  const { after } = dropTarget(body, e.clientY);
  let ph = document.querySelector(".kb-placeholder");
  if (!ph) { ph = document.createElement("div"); ph.className = "kb-placeholder"; }
  body.querySelectorAll(".kb-empty").forEach(el => el.remove());
  if (after) body.insertBefore(ph, after); else body.appendChild(ph);
}

function onDrop(e) {
  const body = e.target.closest(".kb-col-body");
  if (!body || !kb.dragId) return;
  e.preventDefault();
  const task = kb.tasks.find(t => t.id === kb.dragId);
  if (!task || task.projectId !== body.dataset.projectId) {
    kb.dragId = null;
    clearDragUI();
    renderBoard();
    return;
  }
  const { cards, after } = dropTarget(body, e.clientY);
  const id = kb.dragId;
  kb.dragId = null;
  clearDragUI();
  moveTask(id, body.dataset.colBody, orderFor(cards, after));
}

function onDragEnd() { kb.dragId = null; clearDragUI(); renderBoard(); }

// ---------------------------------------------------------------- form kartu

const field = id => $(id);

function fillSelects(t) {
  const projects = projectOptions().map(p => [p.id, p.name]);
  if (t && t.projectId && !projects.some(p => p[0] === t.projectId)) projects.push([t.projectId, "(project dihapus)"]);
  field("tk_project").innerHTML = `<option value="">(Tanpa project)</option>` + projects.map(([v, n]) => `<option value="${escapeHtml(v)}">${escapeHtml(n)}</option>`).join("");
  const people = kb.directory.map(d => [d.email, d.nama]);
  if (t && t.assignee && !people.some(p => p[0] === t.assignee)) people.push([t.assignee, t.assignee + " (nonaktif)"]);
  field("tk_assignee").innerHTML = `<option value="">(Belum ada PIC)</option>` + people.map(([v, n]) => `<option value="${escapeHtml(v)}">${escapeHtml(n)}</option>`).join("");
}

const readForm = () => ({
  title: field("tk_title").value.trim(), description: field("tk_desc").value, projectId: field("tk_project").value,
  assignee: field("tk_assignee").value, status: field("tk_status").value, priority: field("tk_priority").value, due: field("tk_due").value
});

function setFormAlert(msg) {
  const el = $("taskAlert");
  el.textContent = msg || "";
  el.classList.toggle("hidden", !msg);
}

function openTaskForm(id, presetStatus, presetProject = kb.project) {
  const t = id ? kb.tasks.find(x => x.id === id) : null;
  if (id && !t) return;
  const readonly = !canEdit();
  if (!id && readonly) return;
  fillSelects(t);
  const v = t
    ? { title: t.title, description: t.description, projectId: t.projectId, assignee: t.assignee, status: t.status, priority: t.priority, due: t.due }
    : { title: "", description: "", projectId: presetProject || "", assignee: me(), status: presetStatus || "todo", priority: "medium", due: "" };
  field("tk_title").value = v.title; field("tk_desc").value = v.description; field("tk_project").value = v.projectId;
  field("tk_assignee").value = v.assignee; field("tk_status").value = v.status; field("tk_priority").value = v.priority; field("tk_due").value = v.due;
  const sourceVisitId = taskVisitId(t);
  kb.form = { id: t ? t.id : null, base: { ...v }, sourceVisitId, sourceProjectId: t?.projectId || "", saving: false };
  $("taskModalTitle").textContent = t ? (readonly ? "Detail tugas" : "Ubah tugas") : "Tugas baru";
  $("taskMeta").textContent = t ? `Dibuat ${t.createdAt || "-"} oleh ${t.createdBy || "-"} · terakhir diubah ${t.updatedAt || "-"} oleh ${t.updatedBy || "-"}` : "";
  $("taskForm").querySelectorAll("input, textarea, select").forEach(el => { el.disabled = readonly; });
  field("tk_project").disabled = readonly || Boolean(sourceVisitId);
  showVisitSource(sourceVisitId, v.description);
  $("taskSave").classList.toggle("hidden", readonly);
  $("taskDelete").classList.toggle("hidden", !(t && !readonly && (isAdmin() || t.createdBy === me())));
  setFormAlert("");
  $("taskModal").classList.remove("hidden"); $("taskModal").classList.add("flex");
  setTimeout(() => field("tk_title").focus(), 40);
}

function showVisitSource(id, description) {
  $("taskSource").classList.toggle("hidden", !id);
  const pic = String(description || "").match(/^PIC kunjungan: (.*)$/m)?.[1] || "Belum dicatat";
  const date = String(description || "").match(/^Tanggal kunjungan: (.*)$/m)?.[1] || "Belum dicatat";
  $("taskSource").textContent = id ? `Dari pertemuan ${date} · PIC kunjungan: ${pic}. Project mengikuti pertemuan sumber.` : "";
}

export async function openVisitFollowUp(visit) {
  if (!state.session || openingVisitTask || kb.pending > 0) return;
  openingVisitTask = true;
  const token = state.session.token;
  try {
    if (!kb.loaded) await pullBoard();
    if (!kb.loaded || !state.session || state.session.token !== token) return;
    const existing = kb.tasks.find(t => taskVisitId(t) === visit.id && t.projectId === visit.projectId);
    if (existing) { openTaskForm(existing.id); return; }
    if (!canEdit()) return;
    if (!projectOptions().some(p => p.id === visit.projectId)) { toast("Project pertemuan belum tersedia. Muat ulang data project.", "warn"); return; }
    const draft = visitTaskDraft(visit, kb.directory);
    openTaskForm(null, "todo", draft.projectId);
    for (const [key, id] of [["title", "tk_title"], ["description", "tk_desc"], ["projectId", "tk_project"], ["assignee", "tk_assignee"], ["status", "tk_status"], ["priority", "tk_priority"], ["due", "tk_due"]]) field(id).value = draft[key];
    kb.form.sourceVisitId = visit.id;
    kb.form.sourceProjectId = visit.projectId;
    field("tk_project").disabled = true;
    $("taskModalTitle").textContent = "Tindak lanjut pertemuan";
    showVisitSource(visit.id, draft.description);
  } finally { openingVisitTask = false; }
}

function closeTaskForm() {
  $("taskModal").classList.add("hidden"); $("taskModal").classList.remove("flex");
  kb.form = null;
}

async function saveTask(e) {
  e.preventDefault();
  if (!kb.form || kb.form.saving || !canEdit()) return;
  const form = kb.form;
  const v = readForm();
  if (form.sourceVisitId) {
    v.description = keepVisitReference(v.description, form.sourceVisitId);
    v.projectId = form.sourceProjectId;
  }
  if (!v.title) { setFormAlert("Judul tugas wajib diisi."); field("tk_title").focus(); return; }
  const isNew = !kb.form.id;
  const changes = {};
  Object.keys(v).forEach(k => { if (isNew || v[k] !== kb.form.base[k]) changes[k] = v[k]; });
  if (!isNew && !Object.keys(changes).length) { closeTaskForm(); return; }
  const id = isNew ? "t_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) : kb.form.id;
  $("taskSave").disabled = true;
  form.saving = true;
  try {
    await write("task_upsert", { id, changes });    // kartu baru tanpa 'order': server menaruhnya di dasar kolom
    closeTaskForm();
    if (form.sourceVisitId) location.hash = projectHref("kanban", v.projectId);
    toast(isNew ? "✓ Tugas ditambahkan" : "✓ Perubahan tersimpan");
  } catch (err) {
    setFormAlert("Gagal menyimpan: " + err.message);
  } finally {
    form.saving = false;
    $("taskSave").disabled = false;
  }
}

async function deleteTask() {
  if (!kb.form || !kb.form.id) return;
  if (!confirm("Hapus aktivitas ini?")) return;
  try {
    await write("task_delete", { id: kb.form.id });
    closeTaskForm();
    toast("🗑️ Aktivitas dihapus");
  } catch (err) {
    setFormAlert("Gagal menghapus: " + err.message);
  }
}

// ---------------------------------------------------------------- inisialisasi

export function applyKanbanProjectScope() {
  kb.project = selectedProjectId();
  kb.filterSig = "";
  populateFilters();
  renderBoard();
}

export function initKanban(onChange = () => {}) {
  onTasksChanged = onChange;
  onTasksChanged(kb.tasks);
  const board = $("kbBoard");
  $("kbSearch").addEventListener("input", e => { kb.q = e.target.value; renderBoard(); });
  $("kbProject").addEventListener("change", e => { kb.project = e.target.value; location.hash = projectHref("kanban", kb.project); renderBoard(); });
  $("kbAssignee").addEventListener("change", e => { kb.assignee = e.target.value; renderBoard(); });
  $("kbMine").addEventListener("change", e => { kb.mine = e.target.checked; renderBoard(); });
  $("kbRefresh").addEventListener("click", () => { setBoardBadge("⏳ Memuat papan...", "blue"); pullBoard(); });
  $("kbAdd").addEventListener("click", () => openTaskForm(null, "todo"));

  board.addEventListener("click", e => {
    if (e.target.closest("[data-visit-source]")) return;
    const add = e.target.closest("[data-add-status]");
    if (add) { openTaskForm(null, add.dataset.addStatus, add.dataset.projectId); return; }
    const card = e.target.closest(".kb-card");
    if (card) openTaskForm(card.dataset.taskId);
  });
  board.addEventListener("dragstart", onDragStart);
  board.addEventListener("dragover", onDragOver);
  board.addEventListener("drop", onDrop);
  board.addEventListener("dragend", onDragEnd);

  $("taskForm").addEventListener("submit", saveTask);
  $("taskCancel").addEventListener("click", closeTaskForm);
  $("taskClose").addEventListener("click", closeTaskForm);
  $("taskDelete").addEventListener("click", deleteTask);
  $("taskModal").addEventListener("click", e => { if (e.target === $("taskModal")) closeTaskForm(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && kb.form) closeTaskForm(); });

  $("kbAdd").classList.toggle("hidden", !canEdit());
  renderBoard();
}

/** Dipanggil saat peran berubah (masuk/keluar) untuk menampilkan atau menyembunyikan tombol tambah. */
export function applyBoardRole() {
  $("kbAdd").classList.toggle("hidden", !canEdit());
  $("kbHint").textContent = canEdit()
    ? "Kelola tugas dan tindak lanjut. Seret kartu antar status dalam project yang sama."
    : "Lihat tugas dan tindak lanjut. Klik kartu untuk membuka detailnya.";
  renderBoard();
}
