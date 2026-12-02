// Kerangka aplikasi: sidebar (lipat di desktop, panel geser di HP) dan perpindahan tampilan (dashboard / kanban).

import { $, safeStorageGet, safeStorageSet } from "./util.js";

const COLLAPSE_KEY = "sdo_sidebar_collapsed";
const SINGLE_KEY = "sdo_layout_single";
const body = document.body;

// nama tampilan -> id bagian halaman. Tambahkan modul baru di sini, di index.html, dan di menu sidebar (data-nav).
const VIEWS = { dashboard: "viewDashboard", kanban: "viewKanban" };
let current = "dashboard";
let onViewChange = () => {};

function closeDrawer() { body.classList.remove("sidebar-open"); }
const viewFromHash = () => { const v = location.hash.replace("#", ""); return VIEWS[v] ? v : "dashboard"; };

export const getView = () => current;

export function setView(name, { updateHash = true } = {}) {
  if (!VIEWS[name]) name = "dashboard";
  const changed = name !== current;
  current = name;
  Object.entries(VIEWS).forEach(([key, id]) => $(id).classList.toggle("hidden", key !== name));
  document.querySelectorAll("#sidebar [data-nav]").forEach(el => {
    if (!VIEWS[el.dataset.nav]) return;
    const on = el.dataset.nav === name;
    el.classList.toggle("active", on);
    if (on) el.setAttribute("aria-current", "page"); else el.removeAttribute("aria-current");
  });
  if (updateHash && location.hash !== "#" + name) history.replaceState(null, "", "#" + name);
  closeDrawer();
  if (changed) { window.scrollTo(0, 0); onViewChange(name); }
}

export function initLayout(onChange) {
  onViewChange = onChange || onViewChange;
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
  window.addEventListener("hashchange", () => setView(viewFromHash(), { updateHash: false }));

  setView(viewFromHash(), { updateHash: false });
}
