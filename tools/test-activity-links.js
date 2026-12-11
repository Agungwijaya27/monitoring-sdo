const assert = require("node:assert/strict");
const { test } = require("node:test");
const { setup } = require("./ui-test-harness");
const { createRuntime } = require("./gas-mock");

test("tindak lanjut: project, PIC, tenggat dan referensi terbawa ke draft", () => {
  const t = setup("js/activity-links.js");
  t.run('draft=visitTaskDraft({id:"visit-a",date:"2026-12-03",projectId:"mks",pic:"PIC A",purpose:"Review",result:"Perlu akses",nextAction:"Konfirmasi akses",nextDate:"2026-12-07"},[{nama:"PIC A",email:"pic@test.local"}])');
  assert.equal(t.ctx.draft.projectId, "mks");
  assert.equal(t.ctx.draft.assignee, "pic@test.local");
  assert.equal(t.ctx.draft.title, "Konfirmasi akses");
  assert.equal(t.ctx.draft.due, "2026-12-07");
  assert.equal(t.run("taskVisitId(draft)"), "visit-a");
});
test("tindak lanjut: PIC sumber tanpa akun tidak diganti dengan akun lain", () => {
  const t = setup("js/activity-links.js");
  t.run('draft=visitTaskDraft({id:"visit-a",date:"2026-12-03",projectId:"mks",pic:"PIC sumber",result:""},[{nama:"Akun lain",email:"other@test.local"}])');
  assert.equal(t.ctx.draft.assignee, "");
  assert.match(t.ctx.draft.description, /PIC kunjungan: PIC sumber/);
});
test("tindak lanjut: catatan panjang dibatasi tanpa kehilangan referensi", () => {
  const t = setup("js/activity-links.js");
  t.run('draft=visitTaskDraft({id:"visit-a",date:"2026-12-03",projectId:"mks",purpose:"x".repeat(300),result:"x".repeat(4000)})');
  assert.equal(t.ctx.draft.title.length, 200);
  assert.equal(t.ctx.draft.description.length, 2000);
  assert.equal(t.run("taskVisitId(draft)"), "visit-a");
});
test("tindak lanjut: referensi dipertahankan saat pengguna mengubah catatan", () => {
  const t = setup("js/activity-links.js");
  assert.equal(t.run('taskVisitId({description:keepVisitReference("Catatan baru","visit-a")})'), "visit-a");
  assert.equal(t.run('keepVisitReference("Referensi kunjungan: visit-a\\nCatatan","visit-a").match(/Referensi kunjungan:/g).length'), 1);
  assert.equal(t.run('taskVisitId({description:"Catatan biasa"})'), "");
});
test("tindak lanjut: tautan sumber mempertahankan project dan ID kunjungan", () => {
  const t = setup("js/activity-links.js");
  assert.equal(t.run('visitHref({id:"visit-a",projectId:"mks"})'), "#daily?project=mks&visit=visit-a");
});
function daily() {
  const t = setup("js/daily-preview.js", { canEdit: () => true });
  t.run('setDailyPreviewData({source:{file:"fixture.xlsx"},projects:[{id:"mks",name:"MKS"}],visits:[{id:"visit-a",projectId:"mks",date:"2026-12-03",pic:"PIC A",purpose:"Review",result:"Hasil",activities:"",imported:true,nextAction:"",nextDate:""}]})');
  return t;
}
test("kunjungan: status tindak lanjut mengikuti tugas tanpa menimpa sumber Excel", () => {
  const t = daily();
  t.run('syncDailyTasks([{id:"t_follow",projectId:"mks",title:"Konfirmasi akses",status:"todo",due:"2026-12-07",description:"Referensi kunjungan: visit-a"}])');
  assert.match(t.$("dailyList").innerHTML, /Konfirmasi akses/);
  assert.equal(t.run('visitStatus(visits[0])'), "Perlu tindak lanjut");
  assert.equal(t.run('visits[0].nextAction'), "");
  t.run('syncDailyTasks([{id:"t_follow",projectId:"mks",title:"Konfirmasi akses",status:"done",description:"Referensi kunjungan: visit-a"}])');
  assert.equal(t.run('visitStatus(visits[0])'), "Selesai");
});
test("kunjungan: referensi project lain tidak mengubah status kunjungan", () => {
  const t = daily();
  t.run('syncDailyTasks([{id:"t_follow",projectId:"nds",title:"Konfirmasi akses",status:"done",description:"Referensi kunjungan: visit-a"}])');
  assert.equal(t.run('visitStatus(visits[0])'), "Tindak lanjut belum dicatat");
});
test("kunjungan: tugas yang dihapus tidak meninggalkan status selesai palsu", () => {
  const t = daily();
  t.run('syncDailyTasks([{id:"t_follow",projectId:"mks",title:"Konfirmasi akses",status:"done",description:"Referensi kunjungan: visit-a"}]);syncDailyTasks([])');
  assert.equal(t.run('visitStatus(visits[0])'), "Tindak lanjut belum dicatat");
});

function board() {
  const rt = createRuntime();
  rt.eval('createUser_("pic@test.local","PIC A","editor",{password:"Test-Password-2026",mustChange:false})');
  const auth = rt.call({ action: "login", email: "pic@test.local", password: "Test-Password-2026" });
  assert.equal(auth.status, "ok");
  rt.call({ action: "upsert", token: auth.token, id: "mks", changes: { name: "MKS", panel: "left", status: "On Track" } });
  const state = { session: { token: auth.token, user: auth.user }, projects: [{ id: "mks", name: "MKS" }] };
  const requests = [];
  const t = setup("js/kanban.js", {
    state, isAdmin: () => false, setTimeout() {}, toast() {},
    applyServerList: projects => { state.projects = projects; }, toProjects: response => response.projects,
    call: async (action, payload = {}) => {
      requests.push(action);
      const response = rt.call({ action, ...payload, token: state.session.token });
      if (response.status !== "ok") throw Error(response.message);
      return response;
    }
  });
  t.ctx.visit = { id: "visit-a", projectId: "mks", date: "2026-12-03", pic: "PIC A", purpose: "Review", result: "Perlu akses", nextAction: "Konfirmasi akses", nextDate: "2026-12-07" };
  return { ...t, rt, requests, state };
}
test("alur: buka draft lalu batal tidak membuat tugas atau mengubah kunjungan", async () => {
  const t = board();
  await t.run("openVisitFollowUp(visit)");
  assert.equal(t.$("tk_project").value, "mks");
  assert.equal(t.$("tk_assignee").value, "pic@test.local");
  assert.equal(t.$("tk_due").value, "2026-12-07");
  assert.equal(t.$("tk_project").disabled, true);
  assert.match(t.$("taskSource").textContent, /PIC A/);
  t.run("closeTaskForm()");
  assert.equal(t.requests.filter(a => a === "task_upsert").length, 0);
  assert.equal(t.run("kb.tasks.length"), 0);
});
test("alur: simpan, buka kembali, dan selesaikan menghasilkan satu tugas terhubung", async () => {
  const t = board(), d = daily();
  t.ctx.changed = tasks => { d.ctx.taskData = JSON.parse(JSON.stringify(tasks)); d.run("syncDailyTasks(taskData)"); };
  t.run("onTasksChanged=changed");
  await t.run("openVisitFollowUp(visit)");
  await t.run("saveTask({preventDefault(){}})");
  assert.equal(t.run("kb.tasks.length"), 1);
  assert.equal(t.ctx.location.hash, "#kanban?project=mks");
  assert.equal(d.run("visitStatus(visits[0])"), "Perlu tindak lanjut");
  await t.run("openVisitFollowUp(visit)");
  assert.ok(t.run("kb.form.id"));
  assert.equal(t.requests.filter(a => a === "task_upsert").length, 1);
  t.$("tk_status").value = "done";
  t.$("tk_desc").value = "Catatan diperbarui";
  t.$("tk_project").value = "nds"; // A locked source project is also enforced when saving.
  await t.run("saveTask({preventDefault(){}})");
  assert.equal(t.run("kb.tasks.length"), 1);
  assert.equal(t.run("kb.tasks[0].projectId"), "mks");
  assert.equal(t.run("taskVisitId(kb.tasks[0])"), "visit-a");
  assert.equal(d.run("visitStatus(visits[0])"), "Selesai");
  assert.match(t.$("kbBoard").innerHTML, /Lihat pertemuan sumber/);
});
test("alur: submit berulang saat masih menyimpan tidak menggandakan tugas", async () => {
  const t = board();
  await t.run("openVisitFollowUp(visit)");
  await Promise.all([t.run("saveTask({preventDefault(){}})"), t.run("saveTask({preventDefault(){}})")]);
  assert.equal(t.requests.filter(a => a === "task_upsert").length, 1);
  assert.equal(t.run("kb.tasks.length"), 1);
});
test("alur: viewer dapat membuka tugas sumber tetapi tidak membuat atau menyimpan tugas", async () => {
  const t = board();
  await t.run("openVisitFollowUp(visit)"); await t.run("saveTask({preventDefault(){}})");
  t.rt.eval('createUser_("viewer@test.local","Viewer","viewer",{password:"Test-Viewer-2026",mustChange:false})');
  const viewer = t.rt.call({ action: "login", email: "viewer@test.local", password: "Test-Viewer-2026" });
  t.state.session = { token: viewer.token, user: viewer.user }; t.ctx.canEdit = () => false;
  await t.run("openVisitFollowUp(visit)");
  assert.ok(t.run("kb.form.id"));
  assert.equal(t.$("taskSave").classList.contains("hidden"), true);
  await t.run("saveTask({preventDefault(){}})");
  t.run('closeTaskForm();visit.id="visit-new"'); await t.run("openVisitFollowUp(visit)");
  assert.equal(t.run("kb.form"), null);
  assert.equal(t.requests.filter(a => a === "task_upsert").length, 1);
});
test("kunjungan: tugas yang datang sebelum data Excel tetap terhubung setelah data dimuat", () => {
  const t = setup("js/daily-preview.js");
  t.run('syncDailyTasks([{id:"t_follow",projectId:"mks",title:"Konfirmasi",status:"done",description:"Referensi kunjungan: visit-a"}]);setDailyPreviewData({source:{file:"fixture.xlsx"},visits:[{id:"visit-a",projectId:"mks",date:"2026-12-03",purpose:"Review",imported:true}]})');
  assert.equal(t.run("visitStatus(visits[0])"), "Selesai");
  t.run("setDailyPreviewData({})");
  assert.equal(t.run("linkedTasks.length"), 0);
});
test("alur: project dari kunjungan lokal tetap terbawa walaupun tidak punya billing", async () => {
  const t = board();
  t.state.previewProjects = [{ id: "bendi", name: "BENDI" }];
  t.run('visit.projectId="bendi"');
  await t.run("openVisitFollowUp(visit)"); await t.run("saveTask({preventDefault(){}})");
  assert.equal(t.run("kb.tasks[0].projectId"), "bendi");
  assert.equal(t.run("taskVisitId(kb.tasks[0])"), "visit-a");
});
test("kunjungan: tautan sumber membuka detail catatan yang sesuai", () => {
  const t = daily(), detail = { open: false };
  t.$("dailyList").querySelectorAll = () => [{ dataset: { visitRecord: "visit-a" }, querySelector: () => detail }];
  t.ctx.location.hash = "#daily?project=mks&visit=visit-a";
  t.run("renderDailyPreview()");
  assert.equal(detail.open, true);
  detail.open = false;
  t.run("renderDailyPreview()");
  assert.equal(detail.open, false);
});
test("kunjungan: status hanya berubah setelah daftar tugas yang baru diterapkan", () => {
  const t = daily();
  t.run('incoming=[{id:"t_follow",projectId:"mks",title:"Konfirmasi",status:"todo",description:"Referensi kunjungan: visit-a"}];syncDailyTasks(incoming);incoming[0].status="done"');
  assert.equal(t.run("visitStatus(visits[0])"), "Perlu tindak lanjut");
  t.run("syncDailyTasks(incoming)");
  assert.equal(t.run("visitStatus(visits[0])"), "Selesai");
});
test("kunjungan: project dan status tugas terhubung tidak ditimpa dari form catatan", () => {
  const t = daily();
  t.form("dailyForm", ["date", "projectId", "pic", "location", "contact", "purpose", "activities", "result", "nextAction", "nextDate", "followUpDone"]);
  t.run('syncDailyTasks([{id:"t_follow",projectId:"mks",title:"Konfirmasi akses",status:"todo",due:"",description:"Referensi kunjungan: visit-a"}]);openVisitForm("visit-a")');
  assert.equal(t.$("dailyForm").elements.projectId.disabled, true);
  assert.equal(t.$("dailyForm").elements.nextAction.disabled, true);
  t.$("dailyForm").elements.projectId.value = "nds";
  t.$("dailyForm").elements.followUpDone.checked = true;
  t.run("saveVisit({preventDefault(){}})");
  assert.equal(t.run("visits[0].projectId"), "mks");
  assert.equal(t.run("visits[0].nextAction"), "");
  assert.equal(t.run("visitStatus(visits[0])"), "Perlu tindak lanjut");
});
test("kunjungan: viewer tidak mendapat tombol ubah atau buat tindak lanjut baru", () => {
  const t = setup("js/daily-preview.js", { canEdit: () => false });
  t.run('setDailyPreviewData({source:{file:"fixture.xlsx"},visits:[{id:"visit-a",projectId:"mks",date:"2026-12-03",purpose:"Review",imported:true}]})');
  assert.doesNotMatch(t.$("dailyList").innerHTML, /data-edit-visit=|data-visit-task=/);
  assert.equal(t.$("dailyAdd").classList.contains("hidden"), true);
  t.run('openVisitForm("visit-a")');
  assert.equal(t.$("dailyDialog").open, false);
});
