const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setup } = require("./ui-test-harness");

const source = { file: "fixture.xlsx" };
const member = (id, options = {}) => ({ id, name: "Anggota " + id, role: "QA", joined: "2026-11-01", imported: true, placements: [{ project: "MKS", client: "BRI", start: "2026-11-10" }], ...options });
const visit = (id, options = {}) => ({ id, date: "2026-12-03", projectId: "mks", pic: "Mutya", location: "Kantor", contact: "Tim QA", purpose: "Review UAT " + id, activities: "Menguji fitur", result: "Ditemukan kendala akses", nextAction: "", nextDate: "", ...options });
const projects = [{ id: "mks", name: "MKS" }, { id: "nds", name: "NDS" }];
function team(members = [], globals) {
  const t = setup("js/team-preview.js", globals);
  t.ctx.data = { source, members };
  t.run("setTeamPreviewData(data)");
  return t;
}
function daily(visits = [], globals) {
  const t = setup("js/daily-preview.js", globals);
  t.form("dailyForm", ["date", "projectId", "pic", "location", "contact", "purpose", "activities", "result", "nextAction", "nextDate", "followUpDone"]);
  t.ctx.data = { source, projects, visits };
  t.run("setDailyPreviewData(data)");
  return t;
}
function fill(t, values) {
  for (const [key, value] of Object.entries(values)) {
    if (key === "followUpDone") t.$("dailyForm").elements[key].checked = value;
    else if (t.$("dailyForm").elements[key]) t.$("dailyForm").elements[key].value = value;
  }
}

test("tim: belum dimuat berbeda dari daftar kosong", () => {
  const t = setup("js/team-preview.js");
  assert.equal(t.run("getPendingOnboarding()"), null);
  t.ctx.data = { source, members: [] }; t.run("setTeamPreviewData(data)");
  assert.equal(t.run("getPendingOnboarding().length"), 0);
});
test("tim: tanggal impor kosong tidak dianggap belum onboarding", () => {
  const t = team([member("unknown", { joined: "", placements: [{ project: "MKS", client: "BRI", start: "" }] })]);
  assert.equal(t.run("statusOf(members[0])"), "unknown");
  assert.equal(t.run("getPendingOnboarding().length"), 0);
  assert.doesNotMatch(t.$("teamGroups").innerHTML, /NaN|Invalid Date/);
  assert.equal(t.run("getTeamDataQuality().missingDates"), 1);
});
test("tim: anggota internal tidak masuk antrean onboarding klien", () => {
  const t = team([member("internal", { imported: false, placements: [{ project: "BENDI", client: "SDO", start: "" }] })]);
  assert.equal(t.run("statusOf(members[0])"), "internal");
  assert.equal(t.run("getPendingOnboarding().length"), 0);
  assert.equal(t.run("getTeamDataQuality().missingDates"), 0);
});
test("tim: menunggu diurutkan sebelum jadwal, dengan jeda terlama dahulu", () => {
  const t = team([
    member("planned", { placements: [{ project: "MKS", client: "BRI", start: "2026-12-10" }] }),
    member("recent", { imported: false, joined: "2026-12-01", placements: [] }),
    member("older", { imported: false, joined: "2026-11-01", placements: [] })
  ]);
  assert.equal(t.run('getPendingOnboarding().map(m=>m.id).join(",")'), "older,recent,planned");
});
test("tim: memakai tanggal penempatan saat ini dan menghormati tanggal acuan", () => {
  const t = team([member("moved", { placements: [{ project: "NDS", client: "BRI", start: "2026-10-01", end: "2026-11-30" }, { project: "MKS", client: "BRI", start: "2026-12-10" }] })]);
  assert.equal(t.run("getPendingOnboarding()[0].start"), "2026-12-10");
  assert.equal(t.run('getPendingOnboarding("2026-12-10").length'), 0);
});
test("tim: rata-rata tidak memasukkan tanggal kosong, negatif, atau masa depan", () => {
  const t = team([member("valid"), member("negative", { joined: "2026-11-20" }), member("missing", { joined: "" }), member("future", { placements: [{ project: "MKS", client: "BRI", start: "2026-12-20" }] })]);
  assert.match(t.$("teamStats").innerHTML, /Dari 1 tanggal lengkap dan valid/);
  assert.match(t.$("teamStats").innerHTML, />9<span/);
});
test("tim: filter project, pencarian, dan status membatasi hasil", () => {
  const t = team([member("a"), member("b", { role: "Backend", placements: [{ project: "NDS", client: "BRI", start: "2026-11-10" }] })]);
  t.run('filters.project="NDS";filters.query="Backend";filters.status="active";renderRows()');
  assert.equal(t.$("teamResultCount").textContent, "1 dari 2 anggota");
  assert.doesNotMatch(t.$("teamGroups").innerHTML, /Anggota a/);
});
test("tim: PIC yang dikenal memicu pembaruan, PIC asing ditolak", () => {
  const t = team([member("a")]); t.ctx.changes = 0;
  t.run("onMembersChanged=()=>changes++");
  assert.equal(t.run('setOnboardingPic("a","Mutya")'), true);
  assert.equal(t.ctx.changes, 1);
  assert.equal(t.run('setOnboardingPic("a","PIC asing")'), false);
  assert.equal(t.run('setOnboardingPic("missing","Mutya")'), false);
  assert.equal(t.run('members[0].onboardingPic'), "Mutya");
});
test("tim: detail mempertahankan PIC sumber, referensi baris, dan masalah tanggal", () => {
  const t = team([member("a", { projectPic: "PIC dari Excel", sources: [{ sheet: "Roster", row: 7 }], issues: ["Tanggal perlu dicek"] })]);
  t.run('openDetail("a")');
  assert.match(t.$("teamDetailRole").textContent, /PIC dari Excel/);
  assert.match(t.$("teamHistory").innerHTML, /Roster, baris 7/);
  assert.match(t.$("teamHistory").innerHTML, /Tanggal perlu dicek/);
});
test("tim: teks dari spreadsheet tidak menjadi HTML aktif", () => {
  const t = team([member("a", { name: '<img src=x onerror="alert(1)">', role: "<script>bad()</script>" })]);
  assert.doesNotMatch(t.$("teamGroups").innerHTML, /<img|<script>/);
  assert.match(t.$("teamGroups").innerHTML, /&lt;img/);
});
test("tim: reset saat logout menghapus nama, sumber, dan filter", () => {
  const t = team([member("private")]);
  t.run('filters.query="private";setTeamPreviewData({})');
  assert.equal(t.run("getPendingOnboarding()"), null);
  assert.equal(t.run("members.length"), 0);
  assert.equal(t.run("filters.query"), "");
  assert.doesNotMatch(t.$("teamGroups").innerHTML, /Anggota private/);
});
test("tim: menolak join project sebelum join SDO", () => {
  const t = team([member("a")]);
  const form = t.form("teamMemberForm", ["name", "role", "joined", "projectJoined", "project", "client", "onboardingPic"]);
  for (const [key, value] of Object.entries({ name: "Anggota baru", role: "QA", joined: "2026-11-10", projectJoined: "2026-11-01", project: "MKS", client: "BRI" })) form.elements[key].value = value;
  t.run("addMember({preventDefault(){}})");
  assert.equal(t.run("members.length"), 1);
  assert.match(t.$("teamFormError").textContent, /tidak boleh sebelum/);
});
test("tim: dua anggota yang ditambah pada waktu sama memiliki ID berbeda", () => {
  const t = team([member("a")]);
  const form = t.form("teamMemberForm", ["name", "role", "joined", "projectJoined", "project", "client", "onboardingPic"]);
  for (const [key, value] of Object.entries({ name: "Anggota baru", role: "QA", joined: "2026-11-10", projectJoined: "", project: "MKS", client: "BRI" })) form.elements[key].value = value;
  t.run("addMember({preventDefault(){}});addMember({preventDefault(){}})");
  assert.equal(t.run("new Set(members.map(m=>m.id)).size"), 3);
});
test("tim: penempatan yang berakhir tidak dianggap aktif", () => {
  const t = team([member("ended", { placements: [{ project: "MKS", client: "BRI", start: "2026-10-01", end: "2026-11-30" }] })]);
  assert.equal(t.run("statusOf(members[0])"), "ended");
  assert.equal(t.run("getPendingOnboarding().length"), 0);
});
test("mode live tidak memuat data pratinjau tim maupun kunjungan", () => {
  const t = team([member("private")], { BACKEND_MODE: "live" });
  assert.equal(t.run("members.length"), 0);
  const d = daily([visit("private")], { BACKEND_MODE: "live" });
  assert.equal(d.run("visits.length"), 0);
});

test("daily: impor tanpa tindak lanjut tidak otomatis berstatus selesai", () => {
  const t = daily([visit("a", { imported: true })]);
  assert.equal(t.run("visitStatus(visits[0])"), "Tindak lanjut belum dicatat");
});
test("daily: filter tanggal, PIC, project, dan kata kunci", () => {
  const t = daily([visit("a"), visit("b", { projectId: "nds", pic: "Agung Tri", date: "2026-12-02" })]);
  t.run('visitFilters.project="nds";visitFilters.pic="Agung Tri";visitFilters.date="2026-12-02";visitFilters.query="akses";renderDailyPreview()');
  assert.equal(t.$("dailyCount").textContent, "1 dari 2 catatan");
  assert.doesNotMatch(t.$("dailyList").innerHTML, /Review UAT a/);
});
test("daily: ringkasan menampilkan kunjungan terbaru dengan tanggal asli", () => {
  const t = daily([visit("old", { date: "2026-10-01" }), visit("new", { date: "2026-12-03" })]);
  const html = t.$("dashboardDailyVisits").innerHTML;
  assert(html.indexOf("Review UAT new") < html.indexOf("Review UAT old"));
  assert.match(html, /2026/);
  assert.equal(t.$("dashboardDailyCount").textContent, "0 hari ini");
});
test("daily: pilihan project gabungan tidak menduplikasi ID", () => {
  const t = daily([], { state: { projects: [{ id: "mks", name: "Nama terbaru" }] } });
  assert.equal(t.run('visitChoices().filter(p=>p.id==="mks").length'), 1);
  assert.equal(t.run('visitProjectName("mks")'), "Nama terbaru");
});
test("daily: form baru mengikuti filter dan tanggal hari ini", () => {
  const t = daily(); t.run('visitFilters.project="nds";visitFilters.pic="Mutya";openVisitForm()');
  assert.equal(t.$("dailyForm").elements.date.value, "2026-12-04");
  assert.equal(t.$("dailyForm").elements.projectId.value, "nds");
  assert.equal(t.$("dailyForm").elements.pic.value, "Mutya");
  assert.equal(t.$("dailyForm").elements.location.required, true);
});
for (const [label, change] of [
  ["tanggal fiktif", { date: "2026-02-30" }], ["tanggal masa depan", { date: "2026-12-05" }],
  ["project kosong", { projectId: "" }], ["PIC asing", { pic: "PIC tidak ada" }],
  ["hasil kosong", { result: " " }], ["target sebelum kunjungan", { nextAction: "Follow up", nextDate: "2026-12-01" }],
  ["target tanpa tindak lanjut", { nextDate: "2026-12-07" }]
]) test("daily: menolak " + label, () => {
  const t = daily(); t.run("openVisitForm()"); fill(t, { ...visit("new"), ...change }); t.submit();
  assert.equal(t.run("visits.length"), 0);
  assert.notEqual(t.$("dailyFormError").textContent, "");
  assert.equal(t.$("dailyDialog").open, true);
});
test("daily: tambah catatan memperbarui ringkasan dan mengosongkan filter", () => {
  const t = daily(); t.run('visitFilters.project="mks";openVisitForm()');
  fill(t, visit("new", { date: "2026-12-04" })); t.submit();
  assert.equal(t.run("visits.length"), 1);
  assert.equal(t.$("dashboardDailyCount").textContent, "1 hari ini");
  assert.equal(t.run("visitFilters.project"), "");
  assert.equal(t.$("dailyDialog").open, false);
});
test("daily: dua penyimpanan pada waktu yang sama tetap punya ID berbeda", () => {
  const t = daily();
  for (let i = 0; i < 2; i++) { t.run("openVisitForm()"); fill(t, visit("new" + i)); t.submit(); }
  assert.equal(t.run("new Set(visits.map(v=>v.id)).size"), 2);
});
test("daily: ubah impor mempertahankan ID, sumber, dan kolom kosong", () => {
  const t = daily([visit("a", { imported: true, location: "", purpose: "", activities: "", source: { sheet: "Visit", row: 4 } })]);
  t.run('openVisitForm("a")');
  assert.equal(t.$("dailyForm").elements.location.required, false);
  assert.equal(t.$("dailyForm").elements.purpose.value, "");
  fill(t, { nextAction: "Konfirmasi akses" }); t.submit();
  assert.equal(t.run("visits.length"), 1);
  assert.equal(t.run("visits[0].id"), "a");
  assert.equal(t.run("visits[0].source.row"), 4);
  assert.equal(t.run("visits[0].location"), "");
  assert.equal(t.run("visitStatus(visits[0])"), "Perlu tindak lanjut");
});
test("daily: menyelesaikan tindak lanjut tidak menghapus riwayat", () => {
  const t = daily([visit("a", { imported: true, nextAction: "Konfirmasi akses" })]);
  t.run('openVisitForm("a")'); fill(t, { followUpDone: true }); t.submit();
  assert.equal(t.run("visitStatus(visits[0])"), "Selesai");
  assert.equal(t.run("visits[0].nextAction"), "Konfirmasi akses");
  assert.equal(t.run("visits.filter(needsVisitFollowUp).length"), 0);
});
test("daily: teks dari Excel di-escape dan sumber baris tetap terlihat", () => {
  const t = daily([visit("a", { purpose: "<img src=x>", result: "<script>bad()</script>", source: { sheet: "Visit", row: 2 } })]);
  assert.doesNotMatch(t.$("dailyList").innerHTML, /<img|<script>/);
  assert.match(t.$("dailyList").innerHTML, /&lt;img/);
  assert.match(t.$("dailyList").innerHTML, /Visit, baris 2/);
});
test("daily: logout membersihkan daftar dan ringkasan kunjungan", () => {
  const t = daily([visit("private")]); t.run("setDailyPreviewData({})");
  assert.equal(t.run("visits.length"), 0);
  assert.doesNotMatch(t.$("dailyList").innerHTML + t.$("dashboardDailyVisits").innerHTML, /Review UAT private/);
});
test("daily: memindahkan catatan ke project lain mengarahkan ke project tujuan", () => {
  const t = daily([visit("a", { imported: true })]);
  t.run('state.projectScope="mks";applyDailyProjectScope();openVisitForm("a")');
  fill(t, { projectId: "nds" }); t.submit();
  assert.equal(t.ctx.location.hash, "#daily?project=nds");
  t.run('state.projectScope=parseProjectRoute(location.hash).projectId;applyDailyProjectScope()');
  assert.match(t.$("dailyList").innerHTML, /Review UAT a/);
  assert.equal(t.$("dailyProject").value, "nds");
});
