// Titik masuk: menyambungkan modul, event, dan memulai sinkronisasi.

import { POLL_INTERVAL_MS, BACKEND_MODE } from "./config.js";
import { $ } from "./util.js";
import { state, hooks, canEdit } from "./state.js";
import { pull, call } from "./api.js";
import { setBadge, toast } from "./ui.js";
import { initAuth } from "./auth.js";
import { initLayout, getView, setView } from "./layout.js";
import { initKanban, pullBoard, applyKanbanProjectScope, openVisitFollowUp } from "./kanban.js";
import { renderAll, updateMaxTimelineMonth } from "./render.js";
import {
  buildBarSections, openEditModal, openAddProjectModal, requestCloseModal, saveModal,
  deleteCurrentProject, updateModalIndicators, syncModalWithServer, dirtyFields
} from "./modal.js";
import { exportJPG } from "./export.js";
import { initTeamPreview, setTeamPreviewData, applyTeamProjectScope } from "./team-preview.js";
import { renderOnboardingPreview, initOnboardingControls } from "./dashboard.js";
import { initDailyPreview, setDailyPreviewData, applyDailyProjectScope, syncDailyTasks } from "./daily-preview.js";

// Setelah data server diterapkan: gambar ulang dashboard dan segarkan form yang sedang terbuka
hooks.afterApply = (changedIds, sameOrder) => {
  if (changedIds.size > 0 || !sameOrder) renderAll(changedIds);
  if (state.modal.open) syncModalWithServer();
};

// Memudahkan pemeriksaan dari konsol browser dan skrip uji (Playwright)
Object.defineProperty(window, "projects", { get: () => state.projects });

function onProjectClick(e) {
  const row = e.target.closest("[data-project-id]");
  if (!row) return;
  if (!canEdit()) { toast("Akun Anda hanya dapat melihat. Minta peran editor ke admin untuk mengubah data.", "warn"); return; }
  openEditModal(row.getAttribute("data-project-id"));
}
$("leftProjectsContainer").addEventListener("click", onProjectClick);
$("rightProjectsContainer").addEventListener("click", onProjectClick);

$("toggleWaBadge").addEventListener("change", () => renderAll());
$("maxMonthFilter").addEventListener("change", e => updateMaxTimelineMonth(e.target.value));
$("btnAdd").addEventListener("click", openAddProjectModal);
$("workspaceProject").addEventListener("change", e => setView(getView(), { projectId: e.target.value }));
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

// Muat ulang data tampilan yang sedang dibuka (dashboard atau kanban)
const refreshCurrent = () => {
  if (getView() === "team") return;
  return ["kanban", "daily"].includes(getView()) ? pullBoard() : pull();
};

// Sinkron berkala; berhenti saat tab tidak dilihat, langsung tarik saat kembali dibuka
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshCurrent(); });
setInterval(() => { if (!document.hidden) refreshCurrent(); }, POLL_INTERVAL_MS);

// Spanduk peringatan bila bukan mode live biasa
if (BACKEND_MODE !== "live") {
  const banner = document.createElement("div");
  const mock = BACKEND_MODE === "mock";
  banner.className = "no-export max-w-[1720px] mx-auto mb-3 px-4 py-2 rounded-lg border text-xs font-semibold " +
    (mock ? "bg-sky-50 border-sky-300 text-sky-900" : "bg-red-50 border-red-300 text-red-800");
  banner.textContent = mock
    ? "🧪 MODE UJI LOKAL — data memakai salinan di komputer ini (tools/dev-state). Simpan di sini TIDAK mengubah Google Sheets."
    : "⚠️ Dibuka dari komputer lokal tetapi TERHUBUNG KE BACKEND ASLI — setiap simpan mengubah data Google Sheets sungguhan.";
  $("envBanner").append(banner);
}

// Init: tidak ada data yang dimuat sampai pengguna berhasil masuk
initTeamPreview(renderOnboardingPreview);
initOnboardingControls();
initDailyPreview(openVisitFollowUp);
initLayout(view => {
  applyTeamProjectScope();
  applyDailyProjectScope();
  applyKanbanProjectScope();
  renderAll();
  if (!state.session || state.session.mustChange) return;
  if (view === "team") return;
  if (["kanban", "daily"].includes(view)) pullBoard(); else pull();
});
buildBarSections();
renderAll();
initKanban(syncDailyTasks);
initAuth(async () => {
  setBadge("⏳ Menyinkronkan dengan Google Sheets...", "blue");
  if (getView() === "team") pull();
  else refreshCurrent();
  if (BACKEND_MODE !== "mock") return;
  const token = state.session?.token;
  try {
    const data = await call("preview_data");
    if (!token || state.session?.token !== token) return;
    state.previewProjects = data.projects || [];
    setTeamPreviewData(data);
    setDailyPreviewData(data);
    renderAll();
  } catch (err) {
    if (state.session?.token === token) toast(err.message, "warn");
  }
});
