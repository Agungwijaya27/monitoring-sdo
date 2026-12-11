// Satu pilihan project untuk seluruh halaman; URL menyimpan pilihan saat navigasi.
import { state } from "./state.js";
import { $, escapeHtml } from "./util.js";
import { BACKEND_MODE } from "./config.js";

export const selectedProjectId = () => state.projectScope || "";
export const inProjectScope = id => !selectedProjectId() || id === selectedProjectId();
export const projectHref = (view, id = selectedProjectId()) => "#" + view + (id ? "?project=" + encodeURIComponent(id) : "");
export function parseProjectRoute(hash) {
  const [view, query = ""] = String(hash || "").replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  return { view: view || "dashboard", projectId: params.get("project") || "", visitId: params.get("visit") || "" };
}
export function projectOptions() {
  return [...new Map([...(state.previewProjects || []), ...state.projects].map(p => [p.id, p])).values()];
}
export function renderProjectContext() {
  const options = projectOptions(), id = selectedProjectId();
  $("projectContext").classList.toggle("hidden", !state.session || !options.length);
  $("workspaceProject").innerHTML = '<option value="">Semua project</option>' + options.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("") + (id && !options.some(p => p.id === id) ? `<option value="${escapeHtml(id)}">Project belum tersedia</option>` : "");
  $("workspaceProject").value = id;
  const tabs = [
    ["dashboard", "Ringkasan"], ["billing", "Billing"], ["kanban", "Aktivitas Project"],
    ...(BACKEND_MODE === "mock" ? [["team", "Tim project"]] : [])
  ];
  const requestedView = parseProjectRoute(location.hash).view;
  const routeView = requestedView === "daily" ? "kanban" : requestedView;
  const view = tabs.some(([key]) => key === routeView) ? routeView : "dashboard";
  $("projectContextLinks").innerHTML = tabs.map(([key, label]) => `<a href="${escapeHtml(projectHref(key))}" ${key === view ? 'aria-current="page"' : ""}>${label}</a>`).join("");
  document.querySelectorAll("[data-project-link]").forEach(link => { link.href = projectHref(link.dataset.projectLink); });
}
