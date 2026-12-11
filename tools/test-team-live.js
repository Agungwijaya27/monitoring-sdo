const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setup } = require('./ui-test-harness');
const { createRuntime } = require('./gas-mock');

const roster = [{ id: 'person-1', name: 'Nama dari Sheets', role: 'QA', joined: '2026-11-01', imported: true, placements: [{ projectId: 'mks', project: 'MKS', client: 'BRI', start: '2026-12-20', end: '' }], issues: [] }];
function backend() {
  const rt = createRuntime();
  rt.eval('createUser_("viewer@test.local","Viewer","viewer",{password:"Viewer-Kuat-2026",mustChange:false})');
  const token = rt.call({ action: 'login', email: 'viewer@test.local', password: 'Viewer-Kuat-2026' }).token;
  return { rt, token };
}
function seedTeam(rt, extra = {}) {
  const row = { id: 'person-1', name: 'Nama dari Sheets', role: 'QA', joined: '2026-11-01', projectId: 'mks', project: 'MKS', client: 'BRI', start: '', end: '', projectPic: 'PIC sumber', onboardingPic: '', contractEnd: '', imported: 'TRUE', sources: '[{"sheet":"Roster","row":7}]', issues: '[]', ...extra };
  rt.eval(`(function(){const sh=SpreadsheetApp.getActiveSpreadsheet().insertSheet('Tim Project');sh.getRange(1,1,2,${Object.keys(row).length}).setValues(${JSON.stringify([Object.keys(row), Object.values(row)])});})()`);
}

test('team_data: tidak dapat dibaca tanpa login', () => {
  const { rt } = backend();
  const r = rt.call({ action: 'team_data' });
  assert.equal(r.code, 'auth');
  assert.equal(r.members, undefined);
});
test('team_data: viewer membaca roster dan sumber tanpa mengubah Sheet', () => {
  const { rt, token } = backend(); seedTeam(rt);
  const before = JSON.stringify(rt.sheetGrid('Tim Project'));
  const r = rt.call({ action: 'team_data', token });
  assert.equal(r.status, 'ok');
  assert.equal(r.members[0].name, 'Nama dari Sheets');
  assert.equal(r.members[0].placements[0].projectId, 'mks');
  assert.equal(r.members[0].placements[0].start, '');
  assert.equal(r.members[0].imported, true);
  assert.equal(r.members[0].sources[0].row, 7);
  assert.equal(r.projects[0].id, 'mks');
  assert.equal(r.source.kind, 'sheets');
  assert.equal(JSON.stringify(rt.sheetGrid('Tim Project')), before);
});
test('team_data: tab belum dipasang berbeda dari tab kosong', () => {
  const { rt, token } = backend();
  assert.equal(rt.call({ action: 'team_data', token }).code, 'team_setup');
  rt.eval("SpreadsheetApp.getActiveSpreadsheet().insertSheet('Tim Project').getRange(1,1,1,2).setValues([['id','name']])");
  const r = rt.call({ action: 'team_data', token });
  assert.equal(r.status, 'ok'); assert.deepEqual(r.members, []);
});
test('team_data: tanggal tampilan Sheets dinormalisasi, tanggal rusak diberi catatan', () => {
  const { rt, token } = backend(); seedTeam(rt, { joined: '01/11/2026', start: '2026-02-30', sources: 'invalid-json' });
  const r = rt.call({ action: 'team_data', token });
  assert.equal(r.status, 'ok');
  assert.equal(r.members[0].joined, '2026-11-01');
  assert.equal(r.members[0].placements[0].start, '');
  assert.ok(r.members[0].issues.length > 0);
});

test('online: menu, rute langsung, dan tab konteks Rekap Tim Project tersedia', () => {
  const location = { hash: '#team?project=mks' };
  const t = setup('js/layout.js', { BACKEND_MODE: 'live', location, history: { replaceState(a,b,hash) { location.hash=hash; } }, window: { scrollTo() {} } });
  t.run('applyRoute()');
  assert.equal(t.run('getView()'), 'team');
  assert.equal(t.$('viewTeam').classList.contains('hidden'), false);
  t.run('state.session={};state.projects=[{id:"mks",name:"MKS"}];renderProjectContext()');
  assert.match(t.$('projectContextLinks').innerHTML, /#team\?project=mks/);
});
test('online: roster tampil, onboarding tersedia, dan logout menghapus data', () => {
  const t = setup('js/team-preview.js', { BACKEND_MODE: 'live' });
  t.ctx.data = { source: { kind: 'sheets', file: 'Tim Project' }, members: roster };
  t.run('setTeamPreviewData(data)');
  assert.match(t.$('teamGroups').innerHTML, /Nama dari Sheets/);
  assert.equal(t.run('getPendingOnboarding().length'), 1);
  assert.equal(t.$('teamAddButton').classList.contains('hidden'), true);
  assert.match(t.$('viewTeam').innerHTML, /team-demo-tag">GOOGLE SHEETS/);
  t.run('setTeamPreviewData({})');
  assert.equal(t.run('getPendingOnboarding()'), null);
  assert.doesNotMatch(t.$('teamGroups').innerHTML, /Nama dari Sheets/);
});
test('online: sinkron ulang mempertahankan pencarian dan form detail yang terbuka', () => {
  const t = setup('js/team-preview.js', { BACKEND_MODE: 'live' });
  t.ctx.data = { source: { kind: 'sheets', file: 'Tim Project' }, members: roster };
  t.run('setTeamPreviewData(data);filters.query="Nama";openDetail("person-1");setTeamPreviewData(data,{preserveFilters:true})');
  assert.equal(t.run('filters.query'), 'Nama');
  assert.equal(t.$('teamDetail').open, true);
});
test('online: penambahan dan PIC lokal tidak mengubah roster Sheets di memori', () => {
  const t = setup('js/team-preview.js', { BACKEND_MODE: 'live' });
  t.ctx.data = { source: { kind: 'sheets' }, members: roster };
  t.run('setTeamPreviewData(data);addMember({preventDefault(){}})');
  assert.equal(t.run('members.length'), 1);
  assert.equal(t.run('setOnboardingPic("person-1","Mutya")'), false);
});

function sync(globals = {}) {
  const writes = [], errors = [];
  const t = setup('js/team-sync.js', {
    BACKEND_MODE: 'live', state: { session: { token: 'active' }, previewProjects: [] },
    setTeamPreviewData: data => writes.push(data), setTeamPreviewError: message => errors.push(message),
    setDailyPreviewData: () => assert.fail('Mode online tidak meminta data contoh kunjungan'),
    renderAll() {}, toast() {}, setBadge() {}, ...globals
  });
  return { ...t, writes, errors };
}
test('sinkron tim: online memanggil team_data sekali untuk permintaan bersamaan', async () => {
  const actions = []; let resolve;
  const t = sync({ call: action => { actions.push(action); return new Promise(r => { resolve = r; }); } });
  const a=t.run('pullTeam()'), b=t.run('pullTeam()');
  assert.deepEqual(actions, ['team_data']);
  resolve({ source: { kind: 'sheets' }, projects: [{ id: 'mks', name: 'MKS' }], members: roster });
  await Promise.all([a,b]);
  assert.equal(t.writes.length, 1);
  assert.equal(t.ctx.state.previewProjects[0].id, 'mks');
});
test('sinkron tim: respons setelah logout tidak mengisi data pengguna lama', async () => {
  let resolve;
  const t=sync({ call: () => new Promise(r => { resolve=r; }) });
  const pending=t.run('pullTeam()'); t.ctx.state.session=null;
  resolve({ source: { kind: 'sheets' }, members: roster }); await pending;
  assert.equal(t.writes.length,0);
});
test('sinkron tim: backend lama menampilkan penjelasan dan tetap dapat dicoba ulang', async () => {
  let attempts=0;
  const t=sync({ call: async () => { attempts++; throw Object.assign(new Error('Aksi tidak dikenal'),{code:'invalid'}); } });
  await t.run('pullTeam()'); await t.run('pullTeam()');
  assert.equal(attempts,2); assert.equal(t.writes.length,0);
  assert.match(t.errors[0],/Apps Script terbaru/);
});
test('sinkron tim: tanpa sesi tidak menghubungi server', async () => {
  const t=sync({ state:{session:null}, call: () => assert.fail('Tidak boleh mengirim permintaan') });
  await t.run('pullTeam()'); assert.equal(t.writes.length,0);
});
