// Referensi kunjungan disimpan bersama catatan tugas agar cocok dengan skema backend saat ini.
import { projectHref } from "./project-scope.js";

export function taskVisitId(task) {
  return String(task?.description || "").match(/^Referensi kunjungan: ([A-Za-z0-9_-]{1,100})$/m)?.[1] || "";
}
export function visitHref(visit) {
  const base = projectHref("daily", visit.projectId);
  return base + (base.includes("?") ? "&" : "?") + "visit=" + encodeURIComponent(visit.id);
}
export function keepVisitReference(description, id) {
  const note = String(description || "").replace(/^Referensi kunjungan: [A-Za-z0-9_-]{1,100}\r?\n?/gm, "").trim();
  return (`Referensi kunjungan: ${id}\n` + note).slice(0, 2000);
}
export function visitTaskDraft(visit, directory = []) {
  const name = value => String(value || "").trim().toLocaleLowerCase("id-ID");
  const assignee = directory.find(person => name(person.nama) === name(visit.pic) && name(visit.pic));
  return {
    title: (visit.nextAction || "Tindak lanjut: " + (visit.purpose || visit.projectName || "Pertemuan")).slice(0, 200),
    projectId: visit.projectId, assignee: assignee?.email || "", status: "todo", priority: "medium", due: visit.nextDate || "",
    description: keepVisitReference([
      "Tanggal kunjungan: " + visit.date,
      "PIC kunjungan: " + (String(visit.pic || "").replace(/\s+/g, " ") || "Belum dicatat"),
      "Pertemuan: " + (visit.purpose || "Belum dicatat"),
      "Hasil: " + (visit.result || "Belum dicatat")
    ].join("\n"), visit.id)
  };
}
