// Catatan kunjungan dari salinan Excel lokal; dimuat sesudah login.
import { BACKEND_MODE } from "./config.js";
import { $, escapeHtml as esc } from "./util.js";
import { state, canEdit } from "./state.js";
import { ONBOARDING_PICS as VISIT_PICS } from "./team-preview.js";
import { selectedProjectId, inProjectScope, projectHref, parseProjectRoute } from "./project-scope.js";
import { taskVisitId } from "./activity-links.js";

const visitDay = (offset = 0) => {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const visitDate = day => new Date(day + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
let previewSource = null;
let previewProjects = [];
const visits = [];
let linkedTasks = [];
let onVisitTask = null;
let revealedVisitRoute = "";
const visitTaskOf = v => v ? linkedTasks.find(t => taskVisitId(t) === v.id && t.projectId === v.projectId) : null;
const visitView = v => {
  const task = visitTaskOf(v);
  return task ? { ...v, nextAction: task.title, nextDate: task.due || "", followUpDone: task.status === "done" } : v;
};
export function syncDailyTasks(tasks) {
  if (BACKEND_MODE !== "mock") return;
  const next = tasks || [];
  if (JSON.stringify(next) === JSON.stringify(linkedTasks)) return;
  linkedTasks = next.map(task => ({ ...task }));
  if ($("dailyList")) renderDailyPreview();
}
let visitSequence = 0;
const visitProjects = () => [...new Map([...previewProjects, ...state.projects].map(p => [p.id, p])).values()];
const visitProjectName = id => visitProjects().find(p => p.id === id)?.name || id.toUpperCase();
const visitPics = () => [...new Set([...VISIT_PICS, ...visits.map(v => v.pic).filter(Boolean)])];
const visitHeading = v => v.purpose || "Kunjungan " + visitProjectName(v.projectId);
const visitStatus = v => {
  const view = visitView(v);
  return needsVisitFollowUp(view) ? "Perlu tindak lanjut" : view.imported && !view.followUpDone ? "Tindak lanjut belum dicatat" : "Selesai";
};
export function setDailyPreviewData(data) {
  if (BACKEND_MODE !== "mock") return;
  previewSource = data.source || null;
  if (!previewSource) { linkedTasks = []; revealedVisitRoute = ""; }
  previewProjects = data.projects || [];
  visits.splice(0, visits.length, ...(data.visits || []));
  Object.assign(visitFilters, { date: "", project: selectedProjectId(), pic: "", query: "" });
  initDailyPreview();
}
const visitFilters = { date: "", project: "", pic: "", query: "" };
let editingVisitId = null;
const sortedVisits = () => visits.map(visitView).sort((a, b) => b.date.localeCompare(a.date));
const needsVisitFollowUp = v => Boolean(visitView(v).nextAction) && !visitView(v).followUpDone;
export function applyDailyProjectScope() {
  if (BACKEND_MODE === "mock") resetVisitFilters();
}
const visitChoices = () => [...new Map([
  ...visitProjects().map(p => [p.id, { id: p.id, name: p.name }]),
  ...visits.filter(v => !visitProjects().some(p => p.id === v.projectId)).map(v => [v.projectId, { id: v.projectId, name: visitProjectName(v.projectId) }])
]).values()];

export function renderDailyDashboard() {
  const local = BACKEND_MODE === "mock";
  $("dashboardDailyPanel").classList.toggle("hidden", !local);
  if (!local) { $("dashboardDailyVisits").innerHTML = ""; return; }
  const projectFilter = $("dailyProject");
  if (projectFilter) {
    const choices = visitChoices(), signature = JSON.stringify(choices);
    if (projectFilter.dataset.choices !== signature) {
      projectFilter.innerHTML = '<option value="">Semua project</option>' + choices.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
      projectFilter.dataset.choices = signature;
    }
    projectFilter.value = visitFilters.project;
  }
  const scoped = sortedVisits().filter(v => inProjectScope(v.projectId));
  const todayVisits = scoped.filter(v => v.date === visitDay());
  $("dashboardDailyCount").textContent = `${todayVisits.length} hari ini`;
  $("dashboardDailyVisits").innerHTML = scoped.length ? scoped.slice(0, 3).map(v => `<a href="${esc(projectHref("daily", v.projectId))}" class="daily-home-item"><span class="daily-home-icon" aria-hidden="true">↗</span><span><strong>${esc(visitHeading(v))}</strong><small>${esc(visitProjectName(v.projectId))} · ${esc(v.pic || "PIC belum diisi")} &middot; ${esc(visitDate(v.date))}</small><em>${visitStatus(v)}</em></span></a>`).join("") : '<p class="home-no-data">Belum ada catatan kunjungan untuk tampilan ini.</p>';
}

function renderDailyPreview() {
  if (BACKEND_MODE !== "mock") return;
  const expanded = new Set([...$("dailyList").querySelectorAll("[data-visit-record]")].filter(row => row.querySelector("details")?.open).map(row => row.dataset.visitRecord));
  const scoped = visits.map(visitView).filter(v => inProjectScope(v.projectId));
  $("dailyStats").innerHTML = [
    ["Kunjungan hari ini", scoped.filter(v => v.date === visitDay()).length],
    ["Perlu tindak lanjut", scoped.filter(needsVisitFollowUp).length],
    ["Total catatan", scoped.length]
  ].map(([label, count]) => `<div class="app-summary-card"><span class="app-summary-label">${label}</span><strong>${count}</strong></div>`).join("");
  const query = visitFilters.query.trim().toLowerCase();
  const list = sortedVisits().filter(v => inProjectScope(v.projectId)
    && (!visitFilters.date || v.date === visitFilters.date)
    && (!visitFilters.project || v.projectId === visitFilters.project)
    && (!visitFilters.pic || v.pic === visitFilters.pic)
    && (!query || `${v.purpose} ${v.activities} ${v.result} ${v.nextAction} ${v.location} ${v.contact} ${v.pic} ${visitProjectName(v.projectId)}`.toLowerCase().includes(query)));
  $("dailyCount").textContent = `${list.length} dari ${scoped.length} catatan`;
  const byDate = new Map();
  list.forEach(v => { if (!byDate.has(v.date)) byDate.set(v.date, []); byDate.get(v.date).push(v); });
  $("dailyList").innerHTML = [...byDate].map(([date, rows]) => `<section class="daily-day">
    <h2>${date === visitDay() ? "Hari ini" : esc(visitDate(date))}<span>${rows.length} kunjungan${date === visitDay() ? " &middot; " + esc(visitDate(date)) : ""}</span></h2>
    <div class="daily-cards">${rows.map(v => `<article class="daily-card" data-visit-record="${esc(v.id)}"><details class="daily-entry">
      <summary class="daily-row">
        <span class="daily-row-main"><strong>${esc(visitHeading(v))}</strong><small>${esc(visitProjectName(v.projectId))} &middot; ${esc(v.pic || "PIC belum diisi")}</small></span>
        <span class="team-status ${needsVisitFollowUp(v) ? "team-status-waiting" : v.imported && !v.followUpDone ? "team-status-planned" : "team-status-active"}">${visitStatus(v)}</span>
        <svg class="daily-row-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>
      </summary>
      <div class="daily-entry-body">
        <div class="daily-detail-actions"><div class="daily-meta"><span><b>Lokasi</b> ${esc(v.location || "Belum dicatat")}</span>${v.contact ? `<span><b>Bertemu</b> ${esc(v.contact)}</span>` : ""}</div><div class="daily-action-buttons">${canEdit() ? `<button type="button" class="daily-edit" data-edit-visit="${esc(v.id)}" aria-label="Ubah ${esc(visitHeading(v))}">Ubah catatan</button>` : ""}${canEdit() || visitTaskOf(v) ? `<button type="button" class="daily-followup-button" data-visit-task="${esc(v.id)}">${visitTaskOf(v) ? "Buka tindak lanjut" : "Buat tindak lanjut"}</button>` : ""}</div></div>
        <div class="daily-content"><section><h4>Tujuan kunjungan</h4><p>${esc(v.purpose || "Belum dicatat di sumber.")}</p></section><section><h4>Kegiatan yang dilakukan</h4><p>${esc(v.activities || "Belum dicatat di sumber.")}</p></section><section class="daily-result"><h4>Hasil kunjungan</h4><p>${esc(v.result || "Belum dicatat di sumber.")}</p></section></div>
        ${v.nextAction ? `<div class="daily-followup ${v.followUpDone ? "is-done" : ""}"><div><strong>${v.followUpDone ? "Tindak lanjut selesai" : "Tindak lanjut"}</strong><p>${esc(v.nextAction)}</p></div>${v.nextDate ? `<span class="daily-due ${needsVisitFollowUp(v) && v.nextDate < visitDay() ? "is-overdue" : ""}">${needsVisitFollowUp(v) && v.nextDate < visitDay() ? "Lewat target &middot; " : "Target &middot; "}${esc(visitDate(v.nextDate))}</span>` : '<span class="daily-due">Target belum diisi</span>'}</div>` : ""}
        ${v.source ? `<p class="daily-source">Sumber: ${esc(v.source.sheet)}, baris ${v.source.row}</p>` : ""}
      </div>
    </details></article>`).join("")}</div>
  </section>`).join("") || '<div class="home-panel home-empty"><strong>Tidak ada catatan yang sesuai</strong><p>Ubah filter atau tambahkan catatan kunjungan baru.</p></div>';
  renderDailyDashboard();
  const requested = parseProjectRoute(location.hash).visitId;
  if (!requested) revealedVisitRoute = "";
  for (const row of $("dailyList").querySelectorAll("[data-visit-record]")) {
    const detail = row?.querySelector("details");
    const reveal = requested && row.dataset.visitRecord === requested && revealedVisitRoute !== location.hash;
    if (detail && (expanded.has(row.dataset.visitRecord) || reveal)) detail.open = true;
    if (reveal && detail) revealedVisitRoute = location.hash;
  }
}

function resetVisitFilters() {
  Object.assign(visitFilters, { date: "", project: selectedProjectId(), pic: "", query: "" });
  for (const id of ["dailySearch", "dailyDate", "dailyPic"]) $(id).value = "";
  $("dailyProject").value = selectedProjectId();
  renderDailyPreview();
}

function openVisitForm(id = null) {
  if (!canEdit()) return;
  const entry = id ? visits.find(v => v.id === id) : null;
  if (id && !entry) return;
  const form = $("dailyForm"); form.reset(); editingVisitId = id;
  const choices = visitChoices();
  if (entry && !choices.some(p => p.id === entry.projectId)) choices.push({ id: entry.projectId, name: visitProjectName(entry.projectId) });
  form.elements.projectId.innerHTML = '<option value="">Pilih project</option>' + choices.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
  const values = entry ? visitView(entry) : { date: visitDay(), projectId: visitFilters.project, pic: visitFilters.pic, location: "", contact: "", purpose: "", activities: "", result: "", nextAction: "", nextDate: "" };
  Object.entries(values).forEach(([key, value]) => { if (form.elements[key]) form.elements[key].value = value; });
  form.elements.pic.innerHTML = '<option value="">Pilih PIC</option>' + visitPics().map(pic => `<option>${esc(pic)}</option>`).join("");
  form.elements.pic.value = values.pic || "";
  form.elements.pic.required = !entry?.imported;
  for (const key of ["location", "purpose", "activities", "result"]) form.elements[key].required = !entry?.imported;
  const linked = Boolean(visitTaskOf(entry));
  form.elements.projectId.disabled = linked;
  form.elements.followUpDone.checked = Boolean(values.followUpDone);
  for (const key of ["nextAction", "nextDate", "followUpDone"]) form.elements[key].disabled = linked;
  $("dailyLinkedNote").classList.toggle("hidden", !linked);
  $("dailyFormTitle").textContent = entry ? "Ubah catatan kunjungan" : "Catat kunjungan";
  $("dailyFormError").textContent = "";
  $("dailyDialog").showModal();
}

function saveVisit(e) {
  e.preventDefault();
  if (!canEdit()) return;
  const existing = visits.find(v => v.id === editingVisitId);
  const data = new FormData($("dailyForm"));
  const record = {};
  for (const key of ["date", "projectId", "pic", "location", "contact", "purpose", "activities", "result", "nextAction", "nextDate"]) record[key] = String(data.get(key) || "").trim();
  record.followUpDone = Boolean(record.nextAction) && data.get("followUpDone") === "on";
  if (visitTaskOf(existing)) Object.assign(record, { projectId: existing.projectId, nextAction: existing.nextAction || "", nextDate: existing.nextDate || "", followUpDone: Boolean(existing.followUpDone) });
  const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value)) && new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
  let error = "";
  if (!validDate(record.date) || record.date > visitDay()) error = "Isi tanggal kunjungan yang valid, hari ini atau sebelumnya.";
  else if (!record.projectId || (!visitPics().includes(record.pic) && !(existing?.imported && !record.pic))) error = "Pilih project dan PIC kunjungan.";
  else if (!existing?.imported && ["location", "purpose", "activities", "result"].some(k => !record[k])) error = "Lokasi, tujuan, kegiatan, dan hasil kunjungan wajib diisi.";
  else if (record.nextDate && !record.nextAction) error = "Isi tindak lanjut untuk tanggal target yang dipilih.";
  else if (record.nextDate && (!validDate(record.nextDate) || record.nextDate < record.date)) error = "Target tindak lanjut tidak boleh sebelum tanggal kunjungan.";
  $("dailyFormError").textContent = error;
  if (error) return;
  const index = visits.findIndex(v => v.id === editingVisitId);
  if (editingVisitId && index < 0) { $("dailyFormError").textContent = "Catatan tidak ditemukan."; return; }
  if (index >= 0) visits[index] = { ...visits[index], ...record, id: editingVisitId };
  else visits.unshift({ ...record, id: "visit-" + Date.now() + "-" + (++visitSequence) });
  resetVisitFilters();
  $("dailyDialog").close();
  $("dailyNotice").textContent = "Catatan disimpan di pratinjau lokal. Perubahan akan hilang saat halaman dimuat ulang.";
  if (selectedProjectId() && selectedProjectId() !== record.projectId) location.hash = projectHref("daily", record.projectId);
}

export function initDailyPreview(onFollowUp) {
  if (BACKEND_MODE !== "mock") return;
  if (typeof onFollowUp === "function") onVisitTask = onFollowUp;
  $("viewDaily").innerHTML = `<header class="daily-heading"><div><h2 class="activity-section-title">Kunjungan &amp; Pertemuan</h2><p class="app-page-description">Catat kunjungan, apa yang dilakukan, hasil pembahasan, dan tindak lanjutnya.</p></div><button type="button" id="dailyAdd" class="team-primary">+ Catat kunjungan</button></header>
    <div class="team-demo-notice"><span class="team-demo-tag">DATA LOKAL</span><span id="dailyNotice">${previewSource ? "Salinan Excel lokal: " + esc(previewSource.file) + ". Lokasi dan tindak lanjut yang kosong belum dicatat di sumber." : "Data Excel akan dimuat sesudah login."}</span></div>
    <div id="dailyStats" class="app-summary daily-stats"></div><div class="daily-filters"><label class="daily-search">Cari catatan<input id="dailySearch" type="search" placeholder="Cari kegiatan, hasil, atau lokasi..."></label><label>Tanggal<input id="dailyDate" type="date"></label><label>Project<select id="dailyProject"><option value="">Semua project</option>${visitProjects().map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select></label><label>PIC<select id="dailyPic"><option value="">Semua PIC</option>${visitPics().map(pic => `<option>${esc(pic)}</option>`).join("")}</select></label><button type="button" id="dailyReset" class="team-secondary">Reset</button></div><p id="dailyCount" class="daily-count"></p><div id="dailyList"></div>
    <dialog id="dailyDialog" class="team-dialog daily-dialog" aria-labelledby="dailyFormTitle"><form id="dailyForm"><div class="team-dialog-head"><div><p class="app-eyebrow">KUNJUNGAN &amp; PERTEMUAN · DATA LOKAL</p><h2 id="dailyFormTitle">Catat kunjungan</h2></div><button type="button" data-close-visit class="team-close" aria-label="Tutup form">×</button></div><div class="team-form"><div class="team-form-grid"><label>Tanggal kunjungan<input name="date" type="date" required max="${visitDay()}"></label><label>Project<select name="projectId" required></select></label><label>PIC kunjungan<select name="pic" required><option value="">Pilih PIC</option>${visitPics().map(pic => `<option>${esc(pic)}</option>`).join("")}</select></label><label>Lokasi / media kunjungan<input name="location" required maxlength="160" placeholder="Kantor klien / meeting online"></label></div><label>Bertemu siapa? (opsional)<input name="contact" maxlength="160" placeholder="Nama atau jabatan pihak yang ditemui"></label><label>Tujuan kunjungan<input name="purpose" required maxlength="160" placeholder="Contoh: Review progres SIK dan kendala tim"></label><label>Kegiatan yang dilakukan<textarea name="activities" required rows="3" maxlength="2000" placeholder="Jelaskan apa yang dikerjakan atau dibahas saat berkunjung."></textarea></label><label>Hasil kunjungan<textarea name="result" required rows="3" maxlength="2000" placeholder="Apa hasil, keputusan, atau kendala yang ditemukan?"></textarea></label><div class="daily-form-divider">Tindak lanjut <span>Isi jika masih ada hal yang perlu dikerjakan.</span></div><label>Rencana tindak lanjut (opsional)<textarea name="nextAction" rows="2" maxlength="2000" placeholder="Apa langkah berikutnya?"></textarea></label><label>Target tindak lanjut (opsional)<input name="nextDate" type="date"></label><label class="daily-completion"><input name="followUpDone" type="checkbox">Tindak lanjut sudah selesai</label><p id="dailyLinkedNote" class="daily-source hidden">Tindak lanjut terhubung ke tugas. Perbarui status dan PIC melalui tab Tugas &amp; Tindak Lanjut.</p><p id="dailyFormError" class="team-form-error" role="alert"></p></div><div class="team-dialog-footer"><button type="button" data-close-visit class="team-secondary">Batal</button><button type="submit" class="team-primary">Simpan di lokal</button></div></form></dialog>`;
  $("dailyAdd").classList.toggle("hidden", !canEdit());
  renderDailyPreview();
  for (const [id, key, event] of [["dailySearch", "query", "input"], ["dailyDate", "date", "change"], ["dailyProject", "project", "change"], ["dailyPic", "pic", "change"]]) $(id).addEventListener(event, e => { visitFilters[key] = e.target.value; if (key === "project") location.hash = projectHref("daily", e.target.value); else renderDailyPreview(); });
  $("dailyReset").addEventListener("click", resetVisitFilters);
  $("dailyAdd").addEventListener("click", () => openVisitForm());
  $("dailyList").addEventListener("click", e => {
    const followUp = e.target.closest("[data-visit-task]");
    if (followUp) {
      const entry = visits.find(v => v.id === followUp.dataset.visitTask);
      if (entry && onVisitTask) onVisitTask({ ...visitView(entry), projectName: visitProjectName(entry.projectId) });
      return;
    }
    const edit = e.target.closest("[data-edit-visit]");
    if (edit) openVisitForm(edit.dataset.editVisit);
  });
  $("dailyForm").addEventListener("submit", saveVisit);
  $("viewDaily").onclick = e => { if (e.target.closest("[data-close-visit]")) $("dailyDialog").close(); };
}
