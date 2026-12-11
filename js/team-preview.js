// Rekap tim: salinan workbook saat lokal, Google Sheets saat online. Diisi sesudah login.
import { BACKEND_MODE } from "./config.js";
import { canEdit } from "./state.js";
import { $, escapeHtml as esc } from "./util.js";
import { selectedProjectId, inProjectScope, projectHref, projectOptions } from "./project-scope.js";

const PROJECTS = [];
export const ONBOARDING_PICS = ["Agung Wijaya", "Mutya", "Agung Tri"];
const members = [];
let memberSequence = 0;
let previewSource = null;
let teamInitialized = false;
export function setTeamPreviewData(data, { preserveFilters = false } = {}) {
  if (BACKEND_MODE !== "mock" && data.source && data.source.kind !== "sheets") return;
  previewSource = data.source || null;
  if (!preserveFilters) Object.assign(filters, { query: "", project: "", status: "" });
  members.splice(0, members.length, ...(data.members || []));
  PROJECTS.splice(0, PROJECTS.length, ...new Set(members.map(m => current(m)?.project).filter(Boolean)));
  if (!teamInitialized || !preserveFilters) initTeamPreview(onMembersChanged);
  else { renderStats(); renderRows(); $("teamNotice").textContent = teamSourceNotice(); }
}
function teamSourceNotice() {
  if (BACKEND_MODE !== "mock") return previewSource
    ? "Data tersinkron dari Google Sheets. Untuk menambah atau mengubah anggota, perbarui tab Tim Project di Spreadsheet."
    : "Data tim akan dimuat dari Google Sheets sesudah login.";
  return previewSource ? "Salinan Excel lokal: " + previewSource.file + ". Data kosong mengikuti sumber; perubahan form akan hilang saat halaman dimuat ulang." : "Data Excel akan dimuat sesudah login.";
}
export function setTeamPreviewError(message) {
  $("teamNotice").textContent = (previewSource ? "Menampilkan data terakhir. " : "") + message;
  if (!previewSource) $("teamGroups").innerHTML = '<div class="team-empty"><strong>Data tim belum dapat dimuat</strong><p>' + esc(message) + '</p></div>';
}
export const getTeamDataQuality = () => previewSource ? { missingDates: members.filter(m => inProjectScope(current(m)?.projectId) && current(m)?.client !== "SDO" && !current(m)?.start).length, file: previewSource.file } : null;
export function applyTeamProjectScope() {
  resetFilters(); renderStats();
}
const filters = { query: "", project: "", status: "" };
let onMembersChanged = () => {};
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dayDiff = (a, b) => !a || !b ? null : Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
const dateLabel = value => value ? new Date(value + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "—";
const current = m => m.placements[m.placements.length - 1];
const projectJoin = m => current(m)?.start || "";
function statusOf(m) {
  const p = current(m), now = today();
  if (p?.client === "SDO") return "internal";
  if (!p || !p.start) return m.imported && !m.onboardingPending ? "unknown" : "waiting";
  if (p.start > now) return "planned";
  if (p.end && p.end < now) return "ended";
  return "active";
}
const STATUS = { active: "Aktif di project", waiting: "Menunggu onboarding", planned: "Terjadwal onboarding", ended: "Penempatan selesai", unknown: "Tanggal onboarding belum diisi", internal: "Tim internal SDO" };
const initials = name => name.split(/\s+/).slice(0, 2).map(s => s[0]).join("").toUpperCase();

// null berarti data tim belum tersedia; [] berarti tersedia dan tidak ada yang menunggu.
export function getPendingOnboarding(asOf = today()) {
  if (!previewSource) return null;
  return members.filter(m => current(m)?.client !== "SDO" && ((!current(m)?.start && (!m.imported || m.onboardingPending)) || current(m)?.start > asOf)).map(m => {
    const p = current(m);
    return { id: m.id, name: m.name, role: m.role, joined: dateLabel(m.joined),
      pic: m.onboardingPic || "", projectPic: m.projectPic || "", issues: m.issues || [],
      project: p?.project || "", projectId: p?.projectId || "", client: p?.client || "", start: p?.start || "",
      startLabel: p?.start ? dateLabel(p.start) : "", waitingDays: m.joined ? Math.max(0, dayDiff(m.joined, asOf)) : null,
      daysUntil: p?.start ? dayDiff(asOf, p.start) : null, status: p?.start ? "planned" : "waiting" };
  }).sort((a, b) => Number(a.status === "planned") - Number(b.status === "planned")
    || (a.status === "planned" ? a.start.localeCompare(b.start) : b.waitingDays - a.waitingDays));
}

export function setOnboardingPic(memberId, pic) {
  if (BACKEND_MODE !== "mock" || !canEdit() || (pic !== "" && !ONBOARDING_PICS.includes(pic))) return false;
  const member = members.find(m => m.id === memberId);
  if (!member) return false;
  member.onboardingPic = pic;
  onMembersChanged();
  return true;
}

function renderStats() {
  const scoped = members.filter(m => inProjectScope(current(m)?.projectId));
  const joined = scoped.filter(m => m.joined && projectJoin(m) && projectJoin(m) >= m.joined && projectJoin(m) <= today());
  const avg = joined.length ? Math.round(joined.reduce((sum, m) => sum + dayDiff(m.joined, projectJoin(m)), 0) / joined.length) : 0;
  $("teamStats").innerHTML = [
    ["Data anggota", scoped.length, "Baris anggota per penempatan", "navy"],
    ["Aktif di project", scoped.filter(m => statusOf(m) === "active").length, "Sedang menjalani penempatan", "green"],
    ["Menunggu onboarding", scoped.filter(m => statusOf(m) === "waiting").length, "Sudah bergabung dengan SDO", "amber"],
    ["Rata-rata jeda project", (joined.length ? avg + '<span class="team-stat-unit">hari</span>' : "\u2014"), `Dari ${joined.length} tanggal lengkap dan valid`, "navy"]
  ].map(([label, value, hint, color]) => `<div class="team-stat"><span class="team-stat-label">${label}</span><strong class="team-stat-value team-ink-${color}">${value}</strong><span class="team-muted">${hint}</span></div>`).join("");
}

function renderRows() {
  $("viewTeam").classList.toggle("team-project-focused", Boolean(selectedProjectId()));
  renderProjectNav();
  $("teamListTitle").textContent = selectedProjectId() ? "Tim " + (members.map(current).find(p => p?.projectId === selectedProjectId())?.project || "project terpilih") : filters.project === "__none" ? "Menunggu penempatan" : filters.project ? "Tim " + filters.project : "Semua anggota tim";
  const query = filters.query.trim().toLowerCase();
  const visible = members.filter(m => {
    const p = current(m);
    return inProjectScope(p?.projectId) && (!query || `${m.name} ${m.role} ${p?.project || ""} ${p?.client || ""}`.toLowerCase().includes(query))
      && (!filters.project || (filters.project === "__none" ? !p : p?.project === filters.project))
      && (!filters.status || statusOf(m) === filters.status);
  });
  $("teamResultCount").textContent = `${visible.length} dari ${members.filter(m => inProjectScope(current(m)?.projectId)).length} anggota`;
  const groups = new Map();
  visible.forEach(m => {
    const key = current(m)?.project || "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  });
  if (!previewSource) {
    $("teamGroups").innerHTML = '<div class="team-empty"><strong>Data tim belum dimuat</strong><p>Daftar anggota akan tampil setelah data berhasil dimuat.</p></div>';
    return;
  }
  $("teamGroups").innerHTML = [...groups].map(([project, people]) => `<section class="team-group">
    <header class="team-group-head"><div class="team-group-title"><span class="team-project-mark">${esc(project.slice(0, 2) || "—")}</span><div><h2>${esc(project || "Belum ada penempatan")}</h2><p>${project ? "Klien: " + esc(current(people[0]).client) : "Anggota yang menunggu join project"}</p></div></div><span class="team-count">${people.length} anggota</span></header>
    <div class="team-table-wrap"><table class="team-table"><thead><tr><th>Anggota</th><th>Join SDO dan Join Project</th><th>Status penempatan</th><th><span class="sr-only">Detail</span></th></tr></thead><tbody>${people.map(m => {
      const p = current(m), join = projectJoin(m), status = statusOf(m);
      return `<tr><td class="team-cell-person"><div class="team-person"><span class="team-avatar">${esc(initials(m.name))}</span><div><strong>${esc(m.name)}</strong><span>${esc(m.role || "Role belum diisi")}</span></div></div><small class="team-tenure">${m.joined ? Math.max(0, dayDiff(m.joined, today())) + " hari bersama SDO" : "Tanggal Join SDO belum tersedia"}</small></td>
        <td class="team-cell-journey"><div class="team-journey"><div class="team-milestone"><span class="team-milestone-label"><i></i>Join SDO</span><strong>${dateLabel(m.joined)}</strong></div><div class="team-journey-gap ${join ? "" : "team-gap-wait"}"><span>${join && m.joined ? (join < m.joined ? "Perlu dicek" : dayDiff(m.joined, join) + " hari") : "Belum lengkap"}</span><div aria-hidden="true">⟶</div></div><div class="team-milestone"><span class="team-milestone-label"><i class="${join ? "team-dot-client" : "team-dot-empty"}"></i>${join > today() ? "Rencana join project" : "Join project"}</span><strong>${join ? dateLabel(join) : "Belum ditentukan"}</strong></div></div></td>
        <td class="team-cell-status"><span class="team-status team-status-${status}"><i></i>${STATUS[status]}</span>${m.projectPic ? `<small>PIC project: ${esc(m.projectPic)}</small>` : ""}</td>
        <td class="team-cell-action"><button type="button" class="team-detail-button" data-member="${esc(m.id)}" aria-label="Detail ${esc(m.name)}">Detail <span aria-hidden="true">↗</span></button></td></tr>`;
    }).join("")}</tbody></table></div></section>`).join("") || '<div class="team-empty"><strong>Anggota tidak ditemukan</strong><p>Coba nama, project, atau status lain.</p></div>';
}

function renderProjectNav() {
  $("teamProjectCount").textContent = `${PROJECTS.length} project`;
  const options = [
    ["", "Semua project", "Seluruh anggota tim", members.length],
    ...PROJECTS.map(p => [p, p, "Klien: " + (current(members.find(m => current(m)?.project === p))?.client || "Belum diisi"), members.filter(m => current(m)?.project === p).length]),
    ["__none", "Belum ditempatkan", "Menunggu project", members.filter(m => !current(m)).length]
  ];
  $("teamProjects").innerHTML = options.map(([id, title, subtitle, count]) => `<button type="button" class="team-project-option ${filters.project === id ? "is-selected" : ""}" data-team-project="${esc(id)}" aria-pressed="${filters.project === id}"><span class="team-nav-mark ${id === "__none" ? "team-nav-wait" : ""}">${id === "" ? "▦" : id === "__none" ? "◷" : esc(title.slice(0, 2))}</span><span class="team-nav-text"><strong>${esc(title)}</strong><small>${esc(subtitle)}</small></span><span class="team-nav-count">${count}</span></button>`).join("");
}

function resetFilters() {
  Object.assign(filters, { query: "", project: "", status: "" });
  $("teamSearch").value = ""; $("teamStatus").value = "";
  renderRows();
}

function openDetail(id) {
  const m = members.find(m => m.id === id);
  if (!m) return;
  $("teamDetailName").textContent = m.name;
  $("teamDetailRole").textContent = `${m.role || "Role belum diisi"} · PIC project: ${m.projectPic || "Belum diisi"} · PIC pendamping onboarding: ${m.onboardingPic || "Belum diisi"}`;
  $("teamHistory").innerHTML = `<li><span class="team-history-dot"></span><div><small>${dateLabel(m.joined)}</small><strong>Bergabung dengan SDO</strong><p>Awal masa kerja di Steradian Data Optima.</p></div></li>` + m.placements.map(p => `<li><span class="team-history-dot"></span><div><small>${dateLabel(p.start)}${p.end ? " – " + dateLabel(p.end) : ""}</small><strong>${esc(p.project)} · ${esc(p.client)}</strong><p>${!p.start ? m.imported ? "Tanggal onboarding belum dicatat di sumber" : "Project tujuan, jadwal belum ditentukan" : p.start > today() ? "Rencana join project" : p.end ? "Penempatan sebelumnya" : "Penempatan saat ini"}</p></div></li>`).join("") + (!m.placements.length ? '<li><span class="team-history-dot team-history-wait"></span><div><strong>Menunggu penempatan</strong><p>Belum ada tanggal bergabung ke project.</p></div></li>' : "");
  if (m.sources?.length) $("teamHistory").innerHTML += `<li><div><strong>Sumber Excel</strong><p>${m.sources.map(v => esc(v.sheet) + ", baris " + v.row).join("<br>")}</p>${(m.issues || []).map(issue => `<p class="team-form-error">${esc(issue)}</p>`).join("")}</div></li>`;
  $("teamDetail").showModal();
}

function addMember(e) {
  e.preventDefault();
  if (BACKEND_MODE !== "mock" || !canEdit()) return;
  const form = $("teamMemberForm"), data = new FormData(form);
  const name = data.get("name").trim(), role = data.get("role").trim();
  const joined = data.get("joined"), start = data.get("projectJoined"), project = data.get("project");
  const onboardingPic = data.get("onboardingPic") || "";
  const error = !name || !role ? "Nama dan posisi wajib diisi." : joined > today() ? "Tanggal join SDO tidak boleh di masa depan." : start && !project ? "Pilih project untuk tanggal join project." : start && start < joined ? "Tanggal join project tidak boleh sebelum join SDO." : onboardingPic && !ONBOARDING_PICS.includes(onboardingPic) ? "Pilih PIC onboarding yang tersedia." : "";
  $("teamFormError").textContent = error;
  if (error) return;
  const projectId = current(members.find(m => current(m)?.project === project) || { placements: [] })?.projectId || projectOptions().find(p => p.name === project)?.id || "";
  members.push({ id: "demo-" + Date.now() + "-" + (++memberSequence), name, role, joined, onboardingPic, placements: project ? [{ project, projectId, client: data.get("client").trim() || "BRI", start }] : [] });
  resetFilters(); renderStats();
  onMembersChanged();
  $("teamAdd").close();
  $("teamNotice").textContent = `${name} ditambahkan di pratinjau lokal. Perubahan ini akan hilang saat halaman dimuat ulang.`;
  if (selectedProjectId() && selectedProjectId() !== projectId) location.hash = projectHref("team", projectId);
}

export function initTeamPreview(onChange = () => {}) {
  teamInitialized = true;
  onMembersChanged = onChange;
  $("btnTeam").classList.remove("hidden");
  $("viewTeam").innerHTML = `
    <header class="team-page-head"><div><button type="button" data-open-sidebar class="lg:hidden mb-3 text-xs font-semibold text-slate-600" aria-label="Buka menu">☰ Menu</button><p class="team-eyebrow">PRISMA / DATA TIM</p><h1>Rekap Tim Project</h1><p class="team-page-description">Kenali tim di setiap project, dari bergabung dengan SDO hingga bergabung dengan project.</p></div><button type="button" id="teamAddButton" class="team-primary">+ Tambah anggota</button></header>
    <div class="team-demo-notice"><span class="team-demo-tag">${BACKEND_MODE === "mock" ? "DATA LOKAL" : "GOOGLE SHEETS"}</span><span id="teamNotice">${esc(teamSourceNotice())}</span></div>
    <div id="teamStats" class="team-stats"></div>
    <div class="team-directory"><aside class="team-project-sidebar"><div class="team-sidebar-heading"><h2>Project</h2><span id="teamProjectCount">${PROJECTS.length} project</span></div><nav id="teamProjects" aria-label="Pilih project tim"></nav><div class="team-sidebar-tip"><strong>SDO → Project</strong><p>Pantau perjalanan anggota sejak bergabung hingga join project.</p></div></aside><div class="team-directory-main"><div class="team-list-heading"><div><h2 id="teamListTitle">Semua anggota tim</h2><p id="teamResultCount" class="team-muted"></p></div><button type="button" id="teamReset" class="team-reset">Reset filter</button></div><div class="team-filter-bar"><label class="team-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg><span class="sr-only">Cari nama atau posisi</span><input id="teamSearch" type="search" placeholder="Cari nama atau posisi..."></label><label><span class="sr-only">Status</span><select id="teamStatus"><option value="">Semua status</option>${Object.entries(STATUS).map(([key, text]) => `<option value="${key}">${text}</option>`).join("")}</select></label></div><div id="teamGroups" class="team-groups"></div></div></div>
    <p class="team-footnote">Jeda penempatan dihitung dari join SDO ke tanggal bergabung dengan project saat ini (onboarding). Detail menampilkan riwayat perpindahan project.</p>
    <dialog id="teamDetail" class="team-dialog" aria-labelledby="teamDetailName"><div class="team-dialog-head"><div><p class="team-eyebrow">RIWAYAT ANGGOTA</p><h2 id="teamDetailName"></h2><p id="teamDetailRole" class="team-muted"></p></div><button type="button" data-close-dialog="teamDetail" class="team-close" aria-label="Tutup detail">×</button></div><ol id="teamHistory" class="team-history"></ol><div class="team-dialog-footer"><button type="button" data-close-dialog="teamDetail" class="team-secondary">Tutup</button></div></dialog>
    <dialog id="teamAdd" class="team-dialog" aria-labelledby="teamAddTitle"><form id="teamMemberForm"><div class="team-dialog-head"><div><p class="team-eyebrow">DATA LOKAL</p><h2 id="teamAddTitle">Tambah anggota</h2><p class="team-muted">Tambahkan data untuk mencoba alur penempatan di lokal.</p></div><button type="button" data-close-dialog="teamAdd" class="team-close" aria-label="Tutup form">×</button></div>
      <div class="team-form"><label>Nama lengkap<input name="name" required maxlength="80" placeholder="Nama anggota"></label><label>Posisi / role<input name="role" required maxlength="80" placeholder="Contoh: Backend Developer"></label><div class="team-form-grid"><label>Tanggal join SDO<input name="joined" type="date" required max="${today()}"></label><label>Project tujuan<select name="project"><option value="">Belum ditentukan</option>${PROJECTS.map(p => `<option>${esc(p)}</option>`).join("")}</select></label><label>Nama klien<input name="client" value="BRI" maxlength="80"></label><label>Tanggal join project (opsional)<input name="projectJoined" type="date"></label></div><label>PIC pendamping onboarding<select name="onboardingPic"><option value="">Belum ditentukan</option>${ONBOARDING_PICS.map(pic => `<option>${esc(pic)}</option>`).join("")}</select></label><p id="teamFormError" class="team-form-error" role="alert"></p></div><div class="team-dialog-footer"><button type="button" data-close-dialog="teamAdd" class="team-secondary">Batal</button><button type="submit" class="team-primary">Simpan di lokal</button></div></form></dialog>`;
  $("teamAddButton").classList.toggle("hidden", BACKEND_MODE !== "mock" || !canEdit());
  renderStats(); renderRows();
  $("teamSearch").addEventListener("input", e => { filters.query = e.target.value; renderRows(); });
  $("teamProjects").addEventListener("click", e => {
    const btn = e.target.closest("[data-team-project]");
    if (!btn) return;
    filters.project = btn.dataset.teamProject;
    const placement = members.map(current).find(p => p?.project === filters.project);
    location.hash = projectHref("team", placement?.projectId || "");
    renderRows();
  });
  $("teamReset").addEventListener("click", resetFilters);
  $("teamStatus").addEventListener("change", e => { filters.status = e.target.value; renderRows(); });
  $("teamGroups").addEventListener("click", e => { const btn = e.target.closest("[data-member]"); if (btn) openDetail(btn.dataset.member); });
  $("teamAddButton").addEventListener("click", () => {
    if (BACKEND_MODE !== "mock" || !canEdit()) return;
    const form = $("teamMemberForm"); form.reset();
    const placement = selectedProjectId() ? members.map(current).find(p => p?.projectId === selectedProjectId()) : null;
    form.elements.project.value = placement?.project || "";
    form.elements.client.value = placement?.client || "BRI";
    $("teamFormError").textContent = ""; $("teamAdd").showModal();
  });
  $("teamMemberForm").addEventListener("submit", addMember);
  $("viewTeam").onclick = e => { const btn = e.target.closest("[data-close-dialog]"); if (btn) $(btn.dataset.closeDialog).close(); };
}
