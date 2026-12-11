const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setup } = require("./ui-test-harness");

test("project: URL membawa pilihan project ke halaman lain", () => {
  const t = setup("js/project-scope.js"); t.run('state.projectScope="mks"');
  assert.equal(t.run('projectHref("team")'), "#team?project=mks");
  assert.equal(t.run('parseProjectRoute("#daily?project=mks").projectId'), "mks");
  assert.equal(t.run('projectHref("billing","")'), "#billing");
});
test("project: ID di URL aman untuk karakter khusus", () => {
  const t = setup("js/project-scope.js");
  assert.equal(t.run('parseProjectRoute(projectHref("team","a & b")).projectId'), "a & b");
});
test("project: semua project membuka cakupan dan project tertentu membatasinya", () => {
  const t = setup("js/project-scope.js");
  assert.equal(t.run('inProjectScope("mks")'), true);
  t.run('state.projectScope="mks"');
  assert.equal(t.run('inProjectScope("nds")'), false);
});
test("project: data lokal dan billing digabung tanpa ID ganda", () => {
  const t = setup("js/project-scope.js");
  t.run('state.previewProjects=[{id:"mks",name:"Nama lama"},{id:"bendi",name:"BENDI"}];state.projects=[{id:"mks",name:"MKS"}]');
  assert.equal(t.run("projectOptions().length"), 2);
  assert.equal(t.run('projectOptions().find(p=>p.id==="mks").name'), "MKS");
});
test("project: nama dari spreadsheet di-escape pada pilihan dan URL tetap terpilih", () => {
  const t = setup("js/project-scope.js");
  t.run('state.session={};state.projects=[{id:"mks",name:"<script>bad()</script>"}];state.projectScope="mks";renderProjectContext()');
  assert.doesNotMatch(t.$("workspaceProject").innerHTML, /<script>/);
  assert.equal(t.$("workspaceProject").value, "mks");
  assert.match(t.$("projectContextLinks").innerHTML, /#team\?project=mks/);
  assert.doesNotMatch(t.$("projectContextLinks").innerHTML, /href="#daily/);
});
test("project: pilihan yang belum dimuat tidak diam-diam berubah menjadi semua project", () => {
  const t = setup("js/project-scope.js");
  t.run('state.session={};state.projectScope="efs";state.projects=[{id:"mks",name:"MKS"}];renderProjectContext()');
  assert.equal(t.$("workspaceProject").value, "efs");
  assert.match(t.$("workspaceProject").innerHTML, /Project belum tersedia/);
});
test("tim: cakupan project membatasi tabel dan tetap berlaku setelah reset filter", () => {
  const t = setup("js/team-preview.js");
  t.run('state.projectScope="mks";setTeamPreviewData({source:{file:"fixture.xlsx"},members:[{id:"a",name:"Person A",role:"QA",joined:"",imported:true,placements:[{projectId:"mks",project:"MKS",client:"BRI",start:""}]},{id:"b",name:"Person B",role:"QA",joined:"",imported:true,placements:[{projectId:"nds",project:"NDS",client:"BRI",start:""}]}]});resetFilters()');
  assert.equal(t.$("teamResultCount").textContent, "1 dari 1 anggota");
  assert.doesNotMatch(t.$("teamGroups").innerHTML, /Person B/);
});
test("daily: project aktif membatasi daftar, ringkasan dan reset", () => {
  const t = setup("js/daily-preview.js");
  t.run('state.projectScope="mks";setDailyPreviewData({source:{file:"fixture.xlsx"},projects:[{id:"mks",name:"MKS"},{id:"nds",name:"NDS"}],visits:[{id:"a",projectId:"mks",date:"2026-12-03",pic:"Mutya",purpose:"Visit A",activities:"",result:"",nextAction:""},{id:"b",projectId:"nds",date:"2026-12-03",pic:"Mutya",purpose:"Visit B",activities:"",result:"",nextAction:""}]});resetVisitFilters()');
  assert.doesNotMatch(t.$("dailyList").innerHTML + t.$("dashboardDailyVisits").innerHTML, /Visit B/);
  assert.equal(t.$("dailyProject").value, "mks");
});
test("daily: catatan tampil ringkas dengan detail tertutup secara default", () => {
  const t = setup("js/daily-preview.js");
  t.run('setDailyPreviewData({source:{file:"fixture.xlsx"},projects:[],visits:[{id:"a",projectId:"mks",date:"2026-12-03",pic:"Mutya",purpose:"Visit A",activities:"Agenda",result:"Hasil",nextAction:""}]})');
  assert.match(t.$("dailyList").innerHTML, /<details class="daily-entry">/);
  assert.match(t.$("dailyList").innerHTML, /<summary class="daily-row">/);
  assert.doesNotMatch(t.$("dailyList").innerHTML, /<details[^>]*\bopen\b/);
});

function layout() {
  const location = { hash: "#team?project=mks" };
  return setup("js/layout.js", { location, history: { replaceState(a, b, hash) { location.hash = hash; } }, window: { scrollTo() {} } });
}
test("navigasi: URL langsung, pindah halaman dan kembali tetap memilih project yang sama", () => {
  const t = layout(); t.run("applyRoute()");
  assert.equal(t.run("getView()"), "team");
  assert.equal(t.run("selectedProjectId()"), "mks");
  t.run('setView("daily")');
  assert.equal(t.ctx.location.hash, "#daily?project=mks");
  t.run('location.hash="#billing?project=nds";applyRoute()');
  assert.equal(t.run("selectedProjectId()"), "nds");
  assert.equal(t.$("viewBilling").classList.contains("hidden"), false);
  assert.equal(t.$("viewDaily").classList.contains("hidden"), true);
  t.run('setView("team",{projectId:""})');
  assert.equal(t.ctx.location.hash, "#team");
});
test("navigasi: mengganti project pada halaman yang sama memicu pembaruan", () => {
  const t = layout(); t.ctx.updates = 0;
  t.run('onViewChange=()=>updates++;setView("billing",{projectId:"mks"});setView("billing",{projectId:"nds"})');
  assert.equal(t.ctx.updates, 2);
  t.run('setView("billing",{projectId:"nds"})');
  assert.equal(t.ctx.updates, 2);
});
test("navigasi: kedua jenis aktivitas menggunakan judul dan ruang kerja yang sama", () => {
  const t = layout();
  t.run('setView("kanban")');
  assert.equal(t.$("activeViewName").textContent, "Aktivitas Project");
  assert.equal(t.$("activityWorkspace").classList.contains("hidden"), false);
  t.run('setView("daily")');
  assert.equal(t.$("activeViewName").textContent, "Aktivitas Project");
  assert.equal(t.$("activityWorkspace").classList.contains("hidden"), false);
  t.run('setView("team")');
  assert.equal(t.$("activityWorkspace").classList.contains("hidden"), true);
});
test("navigasi: referensi kunjungan berbeda pada project yang sama memicu pembaruan", () => {
  const t = layout(); t.ctx.updates = 0;
  t.run('onViewChange=()=>updates++;setView("daily",{projectId:"mks",visitId:"visit-a"});setView("daily",{projectId:"mks",visitId:"visit-b"})');
  assert.equal(t.ctx.updates, 2);
  assert.equal(t.ctx.location.hash, "#daily?project=mks&visit=visit-b");
});

function billing() {
  const state = { session: {}, projects: [{ id: "mks", name: "Billing A", panel: "left", status: "On Track" }, { id: "nds", name: "Billing B", panel: "right", status: "At Risk" }], maxTimelineMonth: "12/27" };
  const t = setup("js/render.js", { state, BARS: ["blue", "orange", "grey", "red"].map(key => ({ key })), ALL_POSSIBLE_MONTHS: ["12/25", "12/27"], MAX_MONTH_KEY: "test", canEdit: () => false, renderDashboard: rows => { t.rows = rows; } });
  t.$("maxMonthFilter").options = [];
  return t;
}
test("billing: hanya project aktif yang dirender dan semua project dapat ditampilkan lagi", () => {
  const t = billing(); t.run('state.projectScope="mks";renderAll()');
  assert.match(t.$("leftProjectsContainer").innerHTML, /Billing A/);
  assert.doesNotMatch(t.$("rightProjectsContainer").innerHTML, /Billing B/);
  assert.equal(t.$("rightPanelCard").classList.contains("hidden"), true);
  assert.equal(t.rows.length, 1);
  assert.equal(t.ctx.state.projects.length, 2);
  t.run('state.projectScope="";renderAll()');
  assert.match(t.$("rightProjectsContainer").innerHTML, /Billing B/);
  assert.equal(t.$("rightPanelCard").classList.contains("hidden"), false);
});
test("billing: project tim tanpa billing menampilkan keterangan, bukan kartu buatan", () => {
  const t = billing(); t.run('state.projectScope="bendi";renderAll()');
  assert.equal(t.$("billingScopeEmpty").classList.contains("hidden"), false);
  assert.equal(t.$("leftPanelCard").classList.contains("hidden"), true);
  assert.equal(t.$("rightPanelCard").classList.contains("hidden"), true);
  assert.equal(t.rows.length, 0);
});
