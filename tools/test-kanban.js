// Uji perilaku pengelompokan kanban tanpa dependensi browser atau akses Google.
// Jalankan: node tools/test-kanban.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function setup() {
  const nodes = new Map();
  const $ = id => {
    if (!nodes.has(id)) nodes.set(id, {
      innerHTML: "", textContent: "", value: "", dataset: {},
      classList: { add() {}, remove() {}, toggle() {} },
      querySelectorAll: () => [], focus() {}
    });
    return nodes.get(id);
  };
  const requests = [];
  const ctx = vm.createContext({
    $, console, setTimeout: () => {}, location: { hash: "#kanban" }, URLSearchParams, BACKEND_MODE: "mock",
    document: { querySelectorAll: () => [] },
    state: { session: { user: { email: "editor@test.local" } }, projects: [
      { id: "a", name: "Project A" }, { id: "b", name: "Project B" }, { id: "empty", name: "Project Kosong" }
    ] },
    canEdit: () => true, isAdmin: () => false,
    escapeHtml: s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"),
    timeStr: () => "12:00", toast() {}, applyServerList() {}, toProjects: () => [],
    call: async (action, payload) => { requests.push({ action, payload }); return { tasks: [] }; }
  });
  const src = fs.readFileSync(path.join(__dirname, "../js/kanban.js"), "utf8")
    .replace(/^import .*;\r?\n/gm, "").replace(/\bexport /g, "");
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/project-scope.js"), "utf8").replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, ""), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/activity-links.js"), "utf8").replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, ""), ctx);
  vm.runInContext(src, ctx);
  vm.runInContext(`kb.loaded = true; kb.tasks = [
    normalizeTask({ id: "t_aaaa", title: "Tugas A", projectId: "a", status: "todo" }),
    normalizeTask({ id: "t_bbbb", title: "Tugas B", projectId: "b", status: "doing" }),
    normalizeTask({ id: "t_none", title: "Tugas umum", projectId: "", status: "waiting" }),
    normalizeTask({ id: "t_gone", title: "Tugas lama", projectId: "gone", status: "todo" })
  ];`, ctx);
  return { $, ctx, requests, run: code => vm.runInContext(code, ctx) };
}

test("setiap project punya papan terpisah; kartu tidak bercampur", () => {
  const t = setup(); t.run("renderBoard()");
  const sections = [...t.$("kbBoard").innerHTML.matchAll(/<section\b[^>]*data-project-id="([^"]*)"[^>]*>([\s\S]*?)<\/section>/g)];
  assert.equal(sections.length, 4);
  for (const [id, task] of [["a", "t_aaaa"], ["b", "t_bbbb"], ["", "t_none"], ["gone", "t_gone"]]) {
    const section = sections.find(s => s[1] === id);
    assert.ok(section, `bagian project ${id}`);
    assert.equal((section[2].match(/data-task-id=/g) || []).length, 1);
    assert.ok(section[2].includes(`data-task-id="${task}"`));
    assert.equal((section[2].match(/data-col-body=/g) || []).length, 4);
  }
  assert.match(t.$("kbBoard").innerHTML, /Tanpa project/);
});

test("filter project dan pencarian tetap membatasi aktivitas", () => {
  const t = setup(); t.run('kb.project="b"; renderBoard()');
  assert.match(t.$("kbBoard").innerHTML, /Tugas B/);
  assert.doesNotMatch(t.$("kbBoard").innerHTML, /Tugas A|Tugas umum/);
  t.run('kb.project=""; kb.q="Tugas A"; renderBoard()');
  assert.match(t.$("kbBoard").innerHTML, /Tugas A/);
  assert.doesNotMatch(t.$("kbBoard").innerHTML, /Tugas B|Tugas umum/);
});

test("project terpilih yang kosong tetap menyediakan papan dan tombol tambah", () => {
  const t = setup(); t.run('kb.project="empty"; renderBoard()');
  assert.match(t.$("kbBoard").innerHTML, /Project Kosong/);
  assert.equal((t.$("kbBoard").innerHTML.match(/data-add-status=/g) || []).length, 4);
});

test("project yang dihapus tetap menampilkan kartu lama tanpa tombol tambah", () => {
  const t = setup(); t.run("renderBoard()");
  const section = [...t.$("kbBoard").innerHTML.matchAll(/<section\b[^>]*data-project-id="([^"]*)"[^>]*>([\s\S]*?)<\/section>/g)].find(s => s[1] === "gone");
  assert.match(section[2], /Tugas lama/);
  assert.doesNotMatch(section[2], /data-add-status=/);
});

test("viewer dapat melihat pengelompokan tetapi tidak mendapat tombol tambah", () => {
  const t = setup(); t.ctx.canEdit = () => false; t.run("renderBoard()");
  assert.match(t.$("kbBoard").innerHTML, /Project A/);
  assert.doesNotMatch(t.$("kbBoard").innerHTML, /data-add-status=|draggable="true"/);
});

test("menambah dari bagian project memilih project dan status yang benar", () => {
  const t = setup(); t.run('openTaskForm(null, "doing", "b")');
  assert.equal(t.$("tk_project").value, "b");
  assert.equal(t.$("tk_status").value, "doing");
  t.run('kb.project="b"; openTaskForm(null, "todo", "")');
  assert.equal(t.$("tk_project").value, "");
});

test("seret antar project ditolak tanpa mengubah status atau menyimpan", async () => {
  const t = setup();
  t.ctx.dropBody = { dataset: { colBody: "done", projectId: "b" }, querySelectorAll: () => [] };
  t.run('kb.dragId="t_aaaa"; onDrop({target:{closest:()=>dropBody},preventDefault(){}})');
  await Promise.resolve();
  assert.equal(t.run('kb.tasks.find(t=>t.id==="t_aaaa").status'), "todo");
  assert.equal(t.requests.length, 0);
});

test("seret antar status di project yang sama tetap disimpan", async () => {
  const t = setup();
  t.ctx.dropBody = { dataset: { colBody: "done", projectId: "a" }, querySelectorAll: () => [] };
  t.run('kb.dragId="t_aaaa"; onDrop({target:{closest:()=>dropBody},preventDefault(){}})');
  await Promise.resolve();
  assert.equal(t.requests.length, 1);
  assert.equal(t.requests[0].payload.id, "t_aaaa");
  assert.equal(t.requests[0].payload.changes.status, "done");
  assert.equal(t.requests[0].payload.changes.projectId, undefined);
});

test("pilihan project bersama membatasi papan tanpa mencampur project lain", () => {
  const t = setup(); t.run('state.projectScope="a";applyKanbanProjectScope()');
  assert.match(t.$("kbBoard").innerHTML, /Tugas A/);
  assert.doesNotMatch(t.$("kbBoard").innerHTML, /Tugas B|Tugas umum|Tugas lama/);
  t.run('state.projectScope="";applyKanbanProjectScope()');
  assert.match(t.$("kbBoard").innerHTML, /Tugas B/);
});
test("project tim memakai project yang sama saat menambah aktivitas", () => {
  const t = setup();
  t.run('state.previewProjects=[{id:"bendi",name:"BENDI"}];state.projectScope="bendi";applyKanbanProjectScope()');
  assert.match(t.$("kbBoard").innerHTML, /BENDI/);
  assert.equal(t.$("kbAdd").disabled, false);
  t.run('openTaskForm(null,"todo")');
  assert.equal(t.$("tk_project").value, "bendi");
  t.run('state.projectScope="a";applyKanbanProjectScope()');
  assert.equal(t.$("kbAdd").disabled, false);
});
