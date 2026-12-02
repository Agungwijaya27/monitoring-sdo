// Form edit/tambah project: deteksi kolom yang berubah, validasi, cek bentrok, simpan dan hapus.

import { BARS, FIELDS, MONTH_FIELDS, FIELD_LABELS } from "./config.js";
import { $, isBlank, monthToNum, normalizeMonth, nowStr } from "./util.js";
import { state, normalizeProject, ALL_POSSIBLE_MONTHS, canEdit, canDelete } from "./state.js";
import { fetchServer, pull, applyOp, enqueueWrite } from "./api.js";
import { renderAll } from "./render.js";
import { toast } from "./ui.js";

const modal = state.modal;

export function buildBarSections() {
  $("barSections").innerHTML = BARS.map(b => `
    <div class="p-3 rounded-xl border space-y-2 ${b.box}">
      <div class="font-bold ${b.head}">${b.title}</div>
      <div class="grid grid-cols-1 md:grid-cols-4 gap-2">
        <div class="md:col-span-2">
          <label class="block text-slate-600 mb-0.5">Teks Bar</label>
          <input type="text" data-field="${b.key}Text" class="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white">
        </div>
        <div>
          <label class="block text-slate-600 mb-0.5">Bulan Mulai (MM/YY)</label>
          <input type="text" list="monthsDatalist" data-field="${b.key}Start" placeholder="01/26" class="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-semibold">
        </div>
        <div>
          <label class="block text-slate-600 mb-0.5">Bulan Selesai (MM/YY)</label>
          <input type="text" list="monthsDatalist" data-field="${b.key}End" placeholder="09/27" class="w-full border border-slate-300 rounded px-2.5 py-1.5 bg-white font-semibold">
        </div>
      </div>
    </div>
  `).join("");
  $("monthsDatalist").innerHTML = ALL_POSSIBLE_MONTHS.map(m => `<option value="${m}">`).join("");
}

function fieldInput(f) {
  return $("editForm").querySelector(`[data-field="${f}"]`);
}

function readForm() {
  const v = {};
  FIELDS.forEach(f => {
    let val = fieldInput(f).value;
    if (MONTH_FIELDS.includes(f)) val = normalizeMonth(val) || val.trim();
    v[f] = val;
  });
  return v;
}

function fillForm(p) {
  FIELDS.forEach(f => { fieldInput(f).value = p[f] ?? ""; });
}

export function dirtyFields() {
  if (!modal.base) return [];
  const v = readForm();
  return FIELDS.filter(f => v[f] !== modal.base[f]);
}

export function updateModalIndicators() {
  const dirty = new Set(dirtyFields());
  FIELDS.forEach(f => fieldInput(f).classList.toggle("field-dirty", dirty.has(f)));
  const badge = $("modalStateBadge");
  if (modal.saving) {
    badge.textContent = "⏳ Menyimpan...";
    badge.className = "text-[10px] bg-blue-500/20 text-blue-200 border border-blue-400/30 px-2 py-0.5 rounded-full font-semibold";
  } else if (modal.isNew) {
    badge.textContent = "Project baru — belum disimpan";
    badge.className = "text-[10px] bg-amber-500/20 text-amber-200 border border-amber-400/30 px-2 py-0.5 rounded-full font-semibold";
  } else if (dirty.size) {
    badge.textContent = `${dirty.size} perubahan belum disimpan`;
    badge.className = "text-[10px] bg-amber-500/20 text-amber-200 border border-amber-400/30 px-2 py-0.5 rounded-full font-semibold";
  } else {
    badge.textContent = "Belum ada perubahan";
    badge.className = "text-[10px] bg-slate-500/20 text-slate-200 border border-slate-400/30 px-2 py-0.5 rounded-full font-semibold";
  }
}

function showModalAlert(msg, type = "warn") {
  const el = $("modalAlert");
  if (!msg) { el.classList.add("hidden"); return; }
  el.className = "p-3 rounded-lg border text-xs font-semibold " + (type === "err"
    ? "bg-red-50 border-red-300 text-red-800"
    : "bg-amber-50 border-amber-300 text-amber-900");
  el.textContent = msg;
}

function showModal() {
  $("editModal").classList.remove("hidden");
  $("editModal").classList.add("flex");
  modal.open = true;
  const u = state.session && state.session.user;
  $("edit_asUser").textContent = u ? `${u.nama} (${u.email})` : "-";
  showModalAlert(null);
  updateModalIndicators();
  setTimeout(() => fieldInput("name").focus(), 50);
}

export function openEditModal(id) {
  if (!canEdit()) return;
  const p = state.projects.find(x => x.id === id);
  if (!p) return;
  Object.assign(modal, { id, isNew: false, base: { ...p }, saving: false, deletedRemotely: false });
  $("modalTitle").textContent = "Edit Project: " + (p.name || "(Tanpa nama)");
  $("btnDelete").classList.toggle("hidden", !canDelete());
  $("lastUpdatedInfo").textContent = p.updatedAt ? `Terakhir diubah ${p.updatedAt}${p.updatedBy ? " oleh " + p.updatedBy : ""}.` : "";
  fillForm(p);
  showModal();
}

export function openAddProjectModal() {
  if (!canEdit()) return;
  const id = "proj_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
  const draft = normalizeProject({
    id, name: "Project Baru", panel: "left", status: "On Track", score: "-", waBadge: "-",
    blueText: "Total Fitur Pekerjaan 12 Bulan = 100 Fitur", blueStart: "09/26", blueEnd: "09/27",
    orangeText: "-", orangeStart: "09/26", orangeEnd: "09/26",
    greyText: "-", greyStart: "09/26", greyEnd: "09/26",
    redText: "-", redStart: "09/26", redEnd: "09/26"
  });
  Object.assign(modal, { id, isNew: true, base: { ...draft }, saving: false, deletedRemotely: false });
  $("modalTitle").textContent = "Tambah Project Baru";
  $("btnDelete").classList.add("hidden");
  $("lastUpdatedInfo").textContent = "";
  fillForm(draft);
  showModal();
  fieldInput("name").select();
}

function hideModal() {
  modal.open = false;
  modal.base = null;
  $("editModal").classList.add("hidden");
  $("editModal").classList.remove("flex");
}

export function requestCloseModal() {
  if (modal.saving) return;
  if (dirtyFields().length && !modal.isNew) {
    if (!confirm("Ada perubahan yang belum disimpan. Tutup dan buang perubahan?")) return;
  }
  hideModal();
}

// Saat modal terbuka dan data server berubah: kolom yang TIDAK sedang Anda ubah ikut diperbarui,
// kolom yang sedang Anda ubah dibiarkan (akan dicek bentrok saat menyimpan).
export function syncModalWithServer() {
  if (modal.isNew || modal.saving || !modal.base) return;
  const p = state.projects.find(x => x.id === modal.id);
  if (!p) {
    if (!modal.deletedRemotely) {
      modal.deletedRemotely = true;
      showModalAlert("⚠️ Project ini baru saja dihapus oleh pengguna lain. Jika Anda menyimpan, project akan dibuat ulang.", "warn");
    }
    return;
  }
  if (modal.deletedRemotely) { modal.deletedRemotely = false; showModalAlert(null); }
  const current = readForm();
  const updated = [];
  FIELDS.forEach(f => {
    if (p[f] === modal.base[f]) return;
    const input = fieldInput(f);
    if (current[f] === modal.base[f] && document.activeElement !== input) {
      input.value = p[f];
      modal.base[f] = p[f];
      updated.push(FIELD_LABELS[f]);
    }
  });
  if (updated.length) {
    showModalAlert(`ℹ️ ${p.updatedBy || "Pengguna lain"} baru saja mengubah: ${updated.join(", ")}. Form sudah diperbarui otomatis.`, "warn");
    $("lastUpdatedInfo").textContent = p.updatedAt ? `Terakhir diubah ${p.updatedAt}${p.updatedBy ? " oleh " + p.updatedBy : ""}.` : "";
  }
  updateModalIndicators();
}

function validateForm(values) {
  const errors = [];
  FIELDS.forEach(f => fieldInput(f).classList.remove("field-invalid"));
  if (!values.name.trim()) { errors.push("Nama project wajib diisi."); fieldInput("name").classList.add("field-invalid"); }
  BARS.forEach(b => {
    if (isBlank(values[b.key + "Text"])) return;
    const sF = b.key + "Start", eF = b.key + "End";
    const s = monthToNum(values[sF]), e = monthToNum(values[eF]);
    if (s == null) { errors.push(`${FIELD_LABELS[sF]}: format harus MM/YY (contoh 01/26).`); fieldInput(sF).classList.add("field-invalid"); }
    if (e == null) { errors.push(`${FIELD_LABELS[eF]}: format harus MM/YY (contoh 09/27).`); fieldInput(eF).classList.add("field-invalid"); }
    if (s != null && e != null && e < s) { errors.push(`${FIELD_LABELS[eF]} tidak boleh sebelum ${FIELD_LABELS[sF]}.`); fieldInput(eF).classList.add("field-invalid"); }
  });
  return errors;
}

function setSaving(on) {
  modal.saving = on;
  $("btnSave").disabled = on;
  $("btnSave").textContent = on ? "⏳ Menyimpan..." : "💾 Simpan";
  updateModalIndicators();
}

export async function saveModal() {
  if (modal.saving || !modal.open) return;
  if (!canEdit()) { showModalAlert("Peran akun Anda tidak boleh mengubah data.", "err"); return; }
  const values = readForm();
  const errors = validateForm(values);
  if (errors.length) { showModalAlert("Periksa kembali isian: " + errors.join(" "), "err"); return; }

  const changed = modal.isNew ? FIELDS.slice() : dirtyFields();
  if (!changed.length && !modal.deletedRemotely) { hideModal(); return; }

  setSaving(true);
  showModalAlert(null);
  try {
    // 1) Cek data terbaru di server untuk mendeteksi bentrok dengan pengguna lain
    const latest = await fetchServer();
    const cur = latest.find(x => x.id === modal.id);
    if (!modal.isNew && cur) {
      const conflicts = changed.filter(f => cur[f] !== modal.base[f] && cur[f] !== values[f]);
      if (conflicts.length) {
        const detail = conflicts.map(f => `• ${FIELD_LABELS[f]}: sekarang "${cur[f]}" (Anda: "${values[f]}")`).join("\n");
        const ok = confirm(`Kolom berikut juga baru saja diubah oleh ${cur.updatedBy || "pengguna lain"}:\n\n${detail}\n\nOK = timpa dengan isian Anda\nCancel = batal, saya cek dulu`);
        if (!ok) {
          conflicts.forEach(f => { fieldInput(f).value = cur[f]; modal.base[f] = cur[f]; });
          showModalAlert("Isian pada kolom yang bentrok sudah diganti dengan data terbaru dari server. Periksa lalu simpan lagi bila perlu.", "warn");
          setSaving(false);
          return;
        }
      }
    }

    // 2) Kirim HANYA kolom yang berubah (project baru / terhapus: kirim lengkap)
    const changes = {};
    (cur ? changed : FIELDS).forEach(f => { changes[f] = values[f]; });
    // Server mengisi nama pengubah dan waktu dari akun yang login; di layar kita tampilkan dulu perkiraannya.
    const u = state.session.user;
    const op = {
      action: "upsert", id: modal.id, serverChanges: changes, project: cur ? null : { id: modal.id, ...values },
      changes: { ...changes, updatedBy: u.nama, updatedAt: nowStr() }
    };

    // Tampilkan langsung di layar, lalu simpan ke server
    state.projects = applyOp(state.projects, op);
    renderAll(new Set([op.id]));

    await enqueueWrite(op);
    setSaving(false);
    hideModal();
    toast("✓ Tersimpan ke Google Sheets");
  } catch (err) {
    console.error(err);
    setSaving(false);
    showModalAlert("❌ Gagal menyimpan: " + err.message + " — Data Anda masih ada di form, silakan coba Simpan lagi.", "err");
    pull();
  }
}

export async function deleteCurrentProject() {
  if (modal.isNew || modal.saving || !canDelete()) return;
  const p = state.projects.find(x => x.id === modal.id) || modal.base;
  if (!confirm(`Hapus project "${p.name}" dari Web & Google Sheets?`)) return;
  const op = { action: "delete", id: modal.id };
  setSaving(true);
  try {
    state.projects = applyOp(state.projects, op);
    renderAll();
    await enqueueWrite(op);
    setSaving(false);
    hideModal();
    toast("🗑️ Project dihapus");
  } catch (err) {
    console.error(err);
    setSaving(false);
    showModalAlert("❌ Gagal menghapus: " + err.message, "err");
    pull();
  }
}
