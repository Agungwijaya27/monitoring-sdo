// Titik masuk: menyambungkan modul, event, dan memulai sinkronisasi.

import { POLL_INTERVAL_MS } from "./config.js";
import { $ } from "./util.js";
import { state, hooks } from "./state.js";
import { pull } from "./api.js";
import { setBadge } from "./ui.js";
import { renderAll, updateMaxTimelineMonth } from "./render.js";
import {
  buildBarSections, openEditModal, openAddProjectModal, requestCloseModal, saveModal,
  deleteCurrentProject, updateModalIndicators, syncModalWithServer, dirtyFields
} from "./modal.js";
import { exportJPG } from "./export.js";

// Setelah data server diterapkan: gambar ulang dashboard dan segarkan form yang sedang terbuka
hooks.afterApply = (changedIds, sameOrder) => {
  if (changedIds.size > 0 || !sameOrder) renderAll(changedIds);
  if (state.modal.open) syncModalWithServer();
};

// Memudahkan pemeriksaan dari konsol browser dan skrip uji (Playwright)
Object.defineProperty(window, "projects", { get: () => state.projects });

function onProjectClick(e) {
  const row = e.target.closest("[data-project-id]");
  if (row) openEditModal(row.getAttribute("data-project-id"));
}
$("leftProjectsContainer").addEventListener("click", onProjectClick);
$("rightProjectsContainer").addEventListener("click", onProjectClick);

$("toggleWaBadge").addEventListener("change", () => renderAll());
$("maxMonthFilter").addEventListener("change", e => updateMaxTimelineMonth(e.target.value));
$("btnAdd").addEventListener("click", openAddProjectModal);
$("btnRefresh").addEventListener("click", () => { setBadge("⏳ Memuat data terbaru...", "blue"); pull(); });
document.querySelectorAll("[data-export]").forEach(btn =>
  btn.addEventListener("click", () => exportJPG(btn.getAttribute("data-export"))));

$("editModal").addEventListener("click", e => {
  if (e.target === $("editModal")) requestCloseModal();
  const action = e.target.closest("[data-action]")?.getAttribute("data-action");
  if (action === "close") requestCloseModal();
  if (action === "delete") deleteCurrentProject();
});
$("editForm").addEventListener("submit", e => { e.preventDefault(); saveModal(); });
$("editForm").addEventListener("input", updateModalIndicators);
$("editForm").addEventListener("change", updateModalIndicators);

document.addEventListener("keydown", e => {
  if (!state.modal.open) return;
  if (e.key === "Escape") { e.preventDefault(); requestCloseModal(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveModal(); }
});

window.addEventListener("beforeunload", e => {
  if ((state.modal.open && dirtyFields().length) || state.pendingWrites > 0) { e.preventDefault(); e.returnValue = ""; }
});

// Sinkron berkala; berhenti saat tab tidak dilihat, langsung tarik saat kembali dibuka
document.addEventListener("visibilitychange", () => { if (!document.hidden) pull(); });
setInterval(() => { if (!document.hidden) pull(); }, POLL_INTERVAL_MS);

// Init
buildBarSections();
renderAll();
if (state.projects.length) setBadge("⏳ Menampilkan data cache, menyinkronkan...", "amber");
pull();
