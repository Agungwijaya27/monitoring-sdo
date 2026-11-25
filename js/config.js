// Konfigurasi dan definisi kolom dashboard Monitoring Project.
// Modul baru (Kendala Laptop, PKWT, dst.) sebaiknya punya file konfigurasi sendiri di folder js/modules/.

export const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbzRO3zELvuu7mvFHJN-mQDJj8QyEFphpOcl5t3Xq5aKOp_bSIs-fAWehxFg7EAuptv5/exec";
export const POLL_INTERVAL_MS = 5000;
export const CACHE_KEY = "sdo_projects_cache_v8";
export const NAME_KEY = "sdo_editor_name";
export const MAX_MONTH_KEY = "sdo_max_month";

// Empat bar pada timeline setiap project
export const BARS = [
  { key: "blue",   title: "🟦 Bar Biru (Total Fitur / Kontrak Pekerjaan)", box: "bg-blue-50/70 border-blue-200", head: "text-blue-900" },
  { key: "orange", title: "🟧 Bar Oranye (SIK yang Sudah Rilis / Termin) — Isi '-' jika tidak ditampilkan", box: "bg-orange-50/70 border-orange-200", head: "text-orange-900" },
  { key: "grey",   title: "⬜ Bar Abu-Abu (Sisa Fitur Belum Rilis) — Isi '-' jika tidak ditampilkan", box: "bg-slate-100 border-slate-300", head: "text-slate-800" },
  { key: "red",    title: "🟥 Bar Merah Coral (Fitur Go Live / Terdeliver / Resource MD pisahkan dengan '|')", box: "bg-rose-50/70 border-rose-200", head: "text-rose-900" }
];

// Kolom project yang bisa diedit (selain id dan metadata pengubah)
export const FIELDS = ["name", "panel", "status", "score", "waBadge"]
  .concat(...BARS.map(b => [b.key + "Text", b.key + "Start", b.key + "End"]));
export const MONTH_FIELDS = FIELDS.filter(f => /(Start|End)$/.test(f));

export const FIELD_LABELS = {
  name: "Nama Project", panel: "Posisi Panel", status: "Status", score: "Score", waBadge: "Badge WA",
  blueText: "Teks Bar Biru", blueStart: "Mulai Biru", blueEnd: "Selesai Biru",
  orangeText: "Teks Bar Oranye", orangeStart: "Mulai Oranye", orangeEnd: "Selesai Oranye",
  greyText: "Teks Bar Abu", greyStart: "Mulai Abu", greyEnd: "Selesai Abu",
  redText: "Teks Bar Merah", redStart: "Mulai Merah", redEnd: "Selesai Merah"
};
