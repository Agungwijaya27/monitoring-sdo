// Ringkasan dari data project yang sudah dimuat. Tidak membuat permintaan API tambahan.
import { $, escapeHtml as esc } from "./util.js";
import { BACKEND_MODE } from "./config.js";
import { getPendingOnboarding, getTeamDataQuality, ONBOARDING_PICS, setOnboardingPic } from "./team-preview.js";
import { renderDailyDashboard } from "./daily-preview.js";
import { inProjectScope, projectHref } from "./project-scope.js";

export function initOnboardingControls() {
  if (BACKEND_MODE !== "mock") return;
  $("dashboardOnboarding").addEventListener("change", e => {
    const select = e.target.closest("[data-onboarding-pic]");
    if (select) setOnboardingPic(select.dataset.onboardingPic, select.value);
  });
}

export function renderOnboardingPreview() {
  const pending = getPendingOnboarding()?.filter(m => inProjectScope(m.projectId)) ?? null;
  $("dashboardOnboardingPanel").classList.toggle("hidden", pending === null);
  if (pending === null) { $("dashboardOnboarding").innerHTML = ""; return; }
  const counter = $("dashboardPendingCount");
  if (counter) counter.textContent = pending.length;
  const unassigned = pending.filter(m => !m.project).length;
  const unscheduled = pending.filter(m => m.project && !m.start).length;
  const scheduled = pending.filter(m => m.start).length;
  $("dashboardOnboardingCount").textContent = `${pending.length} orang`;
  const quality = getTeamDataQuality();
  $("dashboardOnboardingNote").textContent = [[unassigned, "belum ada project"], [unscheduled, "menunggu jadwal"], [scheduled, "terjadwal"]].filter(([n]) => n).map(([n, text]) => `${n} ${text}`).join(" · ") + (pending.length ? (BACKEND_MODE === "mock" ? ". Salinan Excel lokal." : ". Data dari Google Sheets.") : "Tidak ada status menunggu yang terkonfirmasi.") + (quality?.missingDates ? ` ${quality.missingDates} tanggal onboarding belum diisi di sumber; lihat Rekap Tim Project.` : "");
  $("dashboardOnboarding").innerHTML = pending.length ? `<div class="home-onboarding-grid">${pending.slice(0, 5).map(m => {
    const planned = m.status === "planned";
    const personInitials = m.name.split(/\s+/).slice(0, 2).map(s => s[0]).join("");
    const picInitials = m.pic ? m.pic.split(/\s+/).slice(0, 2).map(s => s[0]).join("") : "—";
    return `<article class="home-onboarding-card ${planned ? "is-planned" : "is-waiting"}">
      <div class="home-onboarding-topline"><span>ONBOARDING</span><span class="team-status ${planned ? "team-status-planned" : "team-status-waiting"}"><i></i>${planned ? "Terjadwal" : m.project ? "Menunggu jadwal" : "Menunggu project"}</span></div>
      <header><span class="team-avatar">${esc(personInitials)}</span><div><strong>${esc(m.name)}</strong><small>${esc(m.role)}</small></div></header>
      <div class="home-onboarding-placement"><span class="home-placement-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg></span><div><span>Project penempatan</span><strong>${esc(m.project || "Belum ditentukan")}</strong></div>${m.client ? `<span class="home-placement-client">${esc(m.client)}</span>` : ""}</div>
      <div class="home-onboarding-dates"><div><span><i class="home-date-dot"></i>Join SDO</span><strong>${esc(m.joined)}</strong></div><div><span><i class="home-date-dot is-project"></i>Join Project</span><strong class="${m.startLabel ? "" : "home-date-pending"}">${esc(m.startLabel || "Belum ditentukan")}</strong></div></div>
      ${m.projectPic ? `<p class="home-source-note">PIC project: ${esc(m.projectPic)}</p>` : ""}
      ${m.issues.length ? `<p class="home-source-note home-data-warning">Perlu dicek: ${m.issues.map(esc).join(" ")}</p>` : ""}
      <div class="home-onboarding-owner"><span class="home-pic-avatar" aria-hidden="true">${esc(picInitials)}</span><label class="home-onboarding-pic" for="onboarding-pic-${esc(m.id)}"><span>PIC pendamping</span>${BACKEND_MODE === "mock" ? `<select id="onboarding-pic-${esc(m.id)}" data-onboarding-pic="${esc(m.id)}"><option value="">Belum ditentukan</option>${ONBOARDING_PICS.map(pic => `<option value="${esc(pic)}" ${pic === m.pic ? "selected" : ""}>${esc(pic)}</option>`).join("")}</select>` : `<strong>${esc(m.pic || "Belum ditentukan")}</strong>`}</label></div>
      <footer><span class="home-waiting-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></svg>${planned ? `${m.daysUntil} hari lagi` : m.waitingDays === null ? "Join SDO belum diisi" : `${m.waitingDays} hari menunggu`}</span><a href="${esc(projectHref("team", m.projectId))}">Lihat tim <span aria-hidden="true">↗</span></a></footer>
    </article>`;
  }).join("")}</div>`
    : '<p class="home-no-data">Tidak ada status menunggu onboarding yang terkonfirmasi di data ini. Tanggal kosong belum berarti orang tersebut belum onboarding.</p>';
}

export function renderDashboard(projects) {
  renderDailyDashboard();
  const pending = getPendingOnboarding()?.filter(m => inProjectScope(m.projectId)) ?? null;
  $("dashboardSummary").classList.toggle("home-has-onboarding", pending !== null);
  const healthy = projects.filter(p => p.status === "On Track").length;
  const attention = projects.filter(p => p.status !== "On Track")
    .sort((a, b) => Number(a.status === "At Risk") - Number(b.status === "At Risk"));
  $("dashboardSummary").innerHTML = [
    ["Total project", projects.length, "Project yang tercatat", "navy"],
    ["Sesuai target", healthy, "Berstatus On Track", "green"],
    ["Perlu perhatian", attention.length, "Berstatus At Risk atau Off Track", "amber"],
    ...(pending !== null ? [["Menunggu join project", pending.length, (BACKEND_MODE === "mock" ? "Mengikuti tanggal di Excel lokal" : "Mengikuti tanggal di Google Sheets"), "navy", "dashboardPendingCount"]] : [])
  ].map(([label, count, hint, color, id]) => `<div class="app-summary-card"><div class="app-summary-label"><span class="app-summary-dot app-dot-${color}"></span>${label}</div><strong${id ? ` id="${id}"` : ""}>${count}</strong><span class="app-summary-hint">${hint}</span></div>`).join("");
  renderOnboardingPreview();

  $("dashboardAttentionCount").textContent = `${attention.length} project`;
  $("dashboardAttention").innerHTML = attention.length ? attention.slice(0, 5).map(p => {
    const risk = p.status === "At Risk";
    return `<a href="${esc(projectHref("billing", p.id))}" class="home-project-link"><span class="home-priority-mark ${risk ? "home-mark-amber" : "home-mark-red"}" aria-hidden="true">!</span><span class="home-project-text"><strong>${esc(p.name || "Tanpa nama")}</strong><small>${p.updatedAt ? "Terakhir diubah " + esc(p.updatedAt) : "Tinjau detail pada Monitoring Billing Project"}</small></span><span class="team-status ${risk ? "team-status-waiting" : "home-status-off"}">${risk ? "At Risk" : "Off Track"}</span><span class="home-link-arrow" aria-hidden="true">→</span></a>`;
  }).join("") : `<div class="home-empty"><span class="home-empty-symbol" aria-hidden="true">${projects.length ? "✓" : "—"}</span><strong>${projects.length ? "Semua project sesuai target" : "Data project belum tersedia"}</strong><p>${projects.length ? "Tidak ada project At Risk atau Off Track saat ini." : "Ringkasan akan muncul setelah data berhasil dimuat."}</p></div>`;
  $("dashboardReviewHint").textContent = attention.length > 5 ? `Menampilkan 5 dari ${attention.length} project yang perlu perhatian.` : "";

  $("dashboardShortcuts").innerHTML = [
    ["billing", "Monitoring Billing Project", "Lihat timeline, rilis SIK, dan status project."],
    ["kanban", "Aktivitas Project", "Kelola tugas, tindak lanjut, dan catatan pertemuan."],
    ["team", "Rekap Tim Project", "Lihat Join SDO, Join Project, dan PIC pendamping."]
  ].map(([view, title, desc]) => `<a href="${esc(projectHref(view))}" class="home-shortcut"><span><strong>${title}</strong><small>${desc}</small></span><span class="home-link-arrow" aria-hidden="true">→</span></a>`).join("");

  $("dashboardAllCount").textContent = `${projects.length} project`;
  $("dashboardAllProjects").innerHTML = projects.length ? `<table class="home-project-table"><thead><tr><th>Project</th><th>Status</th><th>Periode pekerjaan</th></tr></thead><tbody>${projects.map(p => {
    const status = p.status === "On Track" ? "On Track" : p.status === "At Risk" ? "At Risk" : "Off Track";
    const color = status === "On Track" ? "team-status-active" : status === "At Risk" ? "team-status-waiting" : "home-status-off";
    return `<tr><td><a href="${esc(projectHref("billing", p.id))}">${esc(p.name || "Tanpa nama")}</a></td><td><span class="team-status ${color}">${status}</span></td><td>${p.blueStart && p.blueEnd ? esc(p.blueStart) + " – " + esc(p.blueEnd) : "Belum diisi"}</td></tr>`;
  }).join("")}</tbody></table>` : '<p class="home-no-data">Belum ada project yang dapat ditampilkan.</p>';
}
