// Kerangka aplikasi: sidebar (lipat di desktop, panel geser di HP) dan perpindahan tampilan (dashboard / kanban).

import { $, safeStorageGet, safeStorageSet } from "./util.js";
import { BACKEND_MODE } from "./config.js";
import { state } from "./state.js";
import { selectedProjectId, projectHref, parseProjectRoute } from "./project-scope.js";

const COLLAPSE_KEY = "sdo_sidebar_collapsed";
const SINGLE_KEY = "sdo_layout_single";
const body = document.body;

// nama tampilan -> id bagian halaman. Tambahkan modul baru di sini, di index.html, dan di menu sidebar (data-nav).
const VIEWS = { dashboard: "viewDashboard", billing: "viewBilling", kanban: "viewKanban", team: "viewTeam", ...(BACKEND_MODE === "mock" ? { daily: "viewDaily" } : {}) };
let current = "dashboard";
let currentVisit = "";
let onViewChange = () => {};

function closeDrawer() { body.classList.remove("sidebar-open"); }
function applyRoute() {
  const route = parseProjectRoute(location.hash);
  setView(route.view, { updateHash: false, projectId: route.projectId, visitId: route.visitId });
}

export const getView = () => current;

export function setView(name, { updateHash = true, projectId = selectedProjectId(), visitId = "" } = {}) {
  if (!VIEWS[name]) name = "dashboard";
  if (name !== "daily") visitId = "";
  const changed = name !== current || projectId !== selectedProjectId() || visitId !== currentVisit;
  current = name;
  currentVisit = visitId;
  state.projectScope = projectId;
  $("activeViewName").textContent = { dashboard: "Dashboard", billing: "Monitoring Billing Project", kanban: "Aktivitas Project", team: "Rekap Tim Project", daily: "Aktivitas Project" }[name];
  $("activityWorkspace").classList.toggle("hidden", !["kanban", "daily"].includes(name));
  $("activityVisitsTab").classList.toggle("hidden", BACKEND_MODE !== "mock");
  document.querySelectorAll("[data-activity-tab]").forEach(tab => {
    if (tab.dataset.activityTab === name) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  });
  Object.entries(VIEWS).forEach(([key, id]) => $(id).classList.toggle("hidden", key !== name));
  document.querySelectorAll("#sidebar [data-nav]").forEach(el => {
    if (!VIEWS[el.dataset.nav]) return;
    const on = el.dataset.nav === name || (el.dataset.nav === "kanban" && name === "daily");
    el.classList.toggle("active", on);
    if (on) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current");
  });
  const target = projectHref(name) + (visitId ? (projectId ? "&" : "?") + "visit=" + encodeURIComponent(visitId) : "");
  if (updateHash && location.hash !== target) history.replaceState(null, "", target);
  closeDrawer();
  if (changed) { window.scrollTo(0, 0); onViewChange(name); }
}

export function initLayout(onChange) {
  onViewChange = onChange || onViewChange;
  $("workspaceDate").textContent = new Date().toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
  if (safeStorageGet(COLLAPSE_KEY) === "1") body.classList.add("sidebar-collapsed");

  // saat sidebar dilipat, nama menu muncul sebagai tooltip
  document.querySelectorAll("#sidebar .nav-item").forEach(el => {
    const label = el.querySelector("span.sb-label");
    if (label && !el.title) el.title = label.textContent.trim();
  });

  // 1 kolom (ditumpuk, timeline lebih lebar) atau 2 kolom (berdampingan; hanya berlaku bila layar cukup lebar)
  const syncLayoutButton = () => { $("btnLayout").textContent = body.classList.contains("layout-single") ? "▥ 2 kolom" : "▤ 1 kolom"; };
  if (safeStorageGet(SINGLE_KEY) === "1") body.classList.add("layout-single");
  syncLayoutButton();
  $("btnLayout").addEventListener("click", () => {
    safeStorageSet(SINGLE_KEY, body.classList.toggle("layout-single") ? "1" : "0");
    syncLayoutButton();
  });

  $("btnCollapse").addEventListener("click", () => {
    safeStorageSet(COLLAPSE_KEY, body.classList.toggle("sidebar-collapsed") ? "1" : "0");
  });
  document.querySelectorAll("[data-open-sidebar]").forEach(el => el.addEventListener("click", () => body.classList.add("sidebar-open")));
  $("sidebarOverlay").addEventListener("click", closeDrawer);
  document.querySelectorAll("#sidebar .nav-item:not(.disabled)").forEach(el => el.addEventListener("click", () => {
    if (VIEWS[el.dataset.nav]) setView(el.dataset.nav);
    closeDrawer();
  }));
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeDrawer(); });
  window.matchMedia("(min-width: 1024px)").addEventListener("change", closeDrawer);
  window.addEventListener("hashchange", applyRoute);

  applyRoute();
}
