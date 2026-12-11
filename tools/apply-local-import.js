// Jalankan saat dev-server berhenti, setelah import-local-workbook.py.
// Mengganti salinan billing lokal dan kartu demo; data lokal sebelumnya dicadangkan.
const fs = require("fs");
const path = require("path");
const { createRuntime } = require("./gas-mock");

const stateDir = path.join(__dirname, "dev-state");
const projects = JSON.parse(fs.readFileSync(path.join(__dirname, "dev-data.json"), "utf8"));
const tasks = JSON.parse(fs.readFileSync(path.join(__dirname, "dev-import-tasks.json"), "utf8"));
const backup = path.join(stateDir, "backups", new Date().toISOString().replace(/[:.]/g, "-"));
fs.mkdirSync(backup, { recursive: true });
for (const file of ["sheet.json", "props.json"]) {
  if (fs.existsSync(path.join(stateDir, file))) fs.copyFileSync(path.join(stateDir, file), path.join(backup, file));
}
const rt = createRuntime({ persistDir: stateDir });
const auth = rt.call({ action: "login", email: "admin@dev.local", password: "Dev-Admin-2026" });
if (auth.status !== "ok") throw Error("Tidak dapat masuk ke backend lokal. Data belum diganti.");
const grid = rt.sheetGrid();
const fields = rt.eval("FIELDS").slice();
grid.splice(0, grid.length, fields, ...projects.map(p => fields.map(key => p[key] || "")));
const call = input => {
  const result = rt.call({ ...input, token: auth.token });
  if (result.status !== "ok") throw Error(result.message || "Import lokal gagal");
  return result;
};
for (const task of call({ action: "board" }).tasks.filter(t => /^t_demo\d+$/.test(t.id))) call({ action: "task_delete", id: task.id });
for (const task of tasks) call({ action: "task_upsert", ...task });
call({ action: "logout" });
console.log(`${projects.length} project dan ${tasks.length} aktivitas PM dari Excel diterapkan di lokal. Cadangan: ${path.relative(__dirname, backup)}`);
