// Menjalankan pembaca Billing (apps-script/Billing.gs) pada hasil ekspor tab Billing, lalu membandingkannya
// dengan data dashboard yang ada. Hanya membaca: tidak menulis ke Google Sheets.
//
// Pakai:  node tools/billing-prototype.js <billing-rows.json> [--dashboard <URL-backend>] [--full]
//   --dashboard  backend dashboard yang dibandingkan (bawaan: LIVE_APPS_SCRIPT_URL di js/config.js)
//   --full       tampilkan juga kartu hasil bacaan untuk setiap project

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "apps-script", "Billing.gs"), "utf8");
const B = new Function(src + "\nreturn { buildBillingCards_, parseMonths_ };")();

// Nama project di Billing -> id project di dashboard (tidak semua nama sama)
const ALIAS = {
  "MKS": "mks", "Brimen": "brimen", "NDS": "nds", "PPO": "ppo", "ISG": "isg", "Price Predictive": "proj_1794719109323",
  "SSL Automation": "brissl", "Inalum AI Platform": "inalum", "Brispot": "brispot", "EFS": "efs", "QFN 3": "qfn"
};

function arg(name) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; }
const pctText = v => (v == null ? "-" : v + "%");

// Angka dari teks bar dashboard: "SIK Yang Sudah Rilis = 72 Fitur (...)" -> 72
function numIn(text) { const m = String(text || "").match(/=\s*(?:Min\s*)?(\d+)/i); return m ? +m[1] : null; }
const normScore = s => { s = String(s ?? "").trim(); return /^(0(\.\d+)?|1(\.0+)?)$/.test(s) ? Math.round(parseFloat(s) * 1000) / 10 + "%" : s; };
const isBlankBar = t => !t || String(t).trim() === "" || String(t).trim() === "-";

(async () => {
  const file = process.argv[2];
  if (!file) { console.error("Pakai: node tools/billing-prototype.js <billing-rows.json> [--dashboard URL] [--full]"); process.exit(1); }
  const rows = JSON.parse(fs.readFileSync(file, "utf8"));
  const { cards, skipped } = B.buildBillingCards_(rows);

  const cfg = fs.readFileSync(path.join(ROOT, "js", "config.js"), "utf8");
  const url = arg("--dashboard") || cfg.match(/LIVE_APPS_SCRIPT_URL\s*=\s*"([^"]+)"/)[1];
  const dash = (await (await fetch(url + "?t=" + Date.now())).json()).projects;

  console.log(`Billing: ${cards.length} project terbaca, ${skipped.length} disembunyikan (${skipped.join(", ")})`);
  console.log(`Dashboard: ${dash.length} project\n`);

  let total = 0, diffs = 0;
  const unmapped = [];
  for (const c of cards) {
    const id = ALIAS[c.name];
    if (!id) { unmapped.push(c.name); continue; }
    const d = dash.find(p => p.id === id);
    if (!d) { unmapped.push(c.name + " (id " + id + " tidak ada di dashboard)"); continue; }
    const out = [];
    const chk = (field, dashVal, billVal) => { total++; if (String(dashVal ?? "-") !== String(billVal ?? "-")) { diffs++; out.push(`   ${field.padEnd(18)} dashboard: ${String(dashVal ?? "-").padEnd(26)} billing: ${billVal ?? "-"}`); } };
    chk("status", d.status, c.status);
    chk("score", normScore(d.score), c.scorePct == null ? "-" : pctText(c.scorePct));
    chk("biru mulai", d.blueStart, c.bars.blue && c.bars.blue.start);
    chk("biru selesai", d.blueEnd, c.bars.blue && c.bars.blue.end);
    chk("total fitur", numIn(d.blueText), c.total);
    const O = c.bars.orange, G = c.bars.grey, R = c.bars.red;
    chk("oranye mulai", isBlankBar(d.orangeText) ? null : d.orangeStart, O && O.start);
    chk("oranye selesai", isBlankBar(d.orangeText) ? null : d.orangeEnd, O && O.end);
    chk("jumlah rilis", numIn(d.orangeText), c.released);
    chk("abu mulai", isBlankBar(d.greyText) ? null : d.greyStart, G && G.start);
    chk("abu selesai", isBlankBar(d.greyText) ? null : d.greyEnd, G && G.end);
    chk("sisa fitur", numIn(d.greyText), c.remaining != null && G ? c.remaining : null);
    chk("merah mulai", isBlankBar(d.redText) ? null : d.redStart, R && R.start);
    chk("merah selesai", isBlankBar(d.redText) ? null : d.redEnd, R && R.end);
    chk("jumlah go-live", numIn(d.redText), R ? c.released : null);
    console.log(`${out.length ? "≠" : "="} ${c.name}  ->  ${d.name}${out.length ? "" : "   (semua cocok)"}`);
    out.forEach(l => console.log(l));
    c.warnings.forEach(w => console.log("   ⚠ " + w));
    if (process.argv.includes("--full")) console.log("   kartu:", JSON.stringify({ status: c.status, score: c.scorePct, total: c.total, released: c.released, remaining: c.remaining, bars: c.bars }));
  }
  console.log(`\nDi dashboard tetapi tidak ada di Billing: ${dash.filter(p => !Object.values(ALIAS).includes(p.id)).map(p => p.name).join(", ") || "-"}`);
  if (unmapped.length) console.log("Di Billing tetapi belum dipetakan: " + unmapped.join(", "));
  console.log(`\nRingkasan: ${total - diffs} dari ${total} nilai cocok, ${diffs} berbeda.`);
})().catch(e => { console.error(e); process.exit(1); });
