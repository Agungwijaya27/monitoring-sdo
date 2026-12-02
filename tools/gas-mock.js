// Menjalankan file Apps Script ASLI (apps-script/Code.gs dan Auth.gs) di Node dengan layanan Google tiruan,
// untuk server uji lokal dan pengujian otomatis. Tidak terhubung ke Google mana pun.
//
// Layanan yang ditiru: SpreadsheetApp (satu tab di memori), PropertiesService, CacheService (dengan kedaluwarsa dan
// jam yang bisa dimajukan), LockService, Utilities, ContentService, Session, Logger.

const vm = require("vm");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const signed = buf => Array.from(buf, b => (b > 127 ? b - 256 : b));

function createRuntime(opts = {}) {
  const gsDir = opts.gsDir || path.resolve(__dirname, "..", "apps-script");
  const files = opts.files || ["Code.gs", "Auth.gs"];
  const sheetName = opts.sheetName || "Dashboard Project";
  const ownerEmail = opts.ownerEmail || "owner@dev.local";
  const persistDir = opts.persistDir || null;
  const clock = { offsetMs: 0 };
  const logs = [];
  const now = () => Date.now() + clock.offsetMs;

  const load = (file, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(persistDir, file), "utf8")); } catch (e) { return fallback; } };
  // beberapa tab: nama -> grid. Berkas lama (hanya satu grid berupa array) dibaca sebagai tab utama.
  let loaded = persistDir ? load("sheet.json", null) : null;
  if (Array.isArray(loaded)) loaded = { [sheetName]: loaded };
  const grids = loaded || { [sheetName]: opts.initialGrid || [] };
  if (!grids[sheetName]) grids[sheetName] = opts.initialGrid || [];
  const props = new Map(Object.entries(persistDir ? load("props.json", {}) : {}));
  const cache = new Map(); // key -> { v, exp }

  const persist = () => {
    if (!persistDir) return;
    fs.mkdirSync(persistDir, { recursive: true });
    fs.writeFileSync(path.join(persistDir, "sheet.json"), JSON.stringify(grids));
    fs.writeFileSync(path.join(persistDir, "props.json"), JSON.stringify(Object.fromEntries(props)));
  };

  // ---- SpreadsheetApp (beberapa tab)
  const cellStr = v => (v == null ? "" : String(v));
  const makeSheet = name => {
    const g = () => grids[name];
    return {
      getName: () => name,
      getLastRow: () => { let n = g().length; while (n > 0 && g()[n - 1].every(c => cellStr(c) === "")) n--; return n; },
      getLastColumn: () => g().reduce((m, r) => Math.max(m, r.length), 0),
      getRange(r, c, nr = 1, nc = 1) {
        return {
          getDisplayValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cellStr((g()[r - 1 + i] || [])[c - 1 + j]))),
          setNumberFormat() { return this; },
          setValues(vals) {
            vals.forEach((row, i) => { const rr = r - 1 + i; while (g().length <= rr) g().push([]); row.forEach((x, j) => { g()[rr][c - 1 + j] = x; }); });
            return this;
          }
        };
      },
      deleteRow: r => { g().splice(r - 1, 1); }
    };
  };
  const sheets = {};
  const getSheet = name => (grids[name] ? (sheets[name] = sheets[name] || makeSheet(name)) : null);
  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      getSheets: () => Object.keys(grids).map(getSheet),
      getSheetByName: n => getSheet(n),
      insertSheet: n => { if (grids[n]) throw new Error("Nama tab sudah dipakai: " + n); grids[n] = []; return getSheet(n); }
    }),
    flush() {}
  };

  // ---- PropertiesService, CacheService
  const PropertiesService = {
    getScriptProperties: () => ({
      getProperty: k => (props.has(k) ? props.get(k) : null),
      setProperty: (k, v) => { props.set(k, String(v)); },
      deleteProperty: k => { props.delete(k); },
      getProperties: () => Object.fromEntries(props)
    })
  };
  const CacheService = {
    getScriptCache: () => ({
      get: k => { const e = cache.get(k); if (!e) return null; if (e.exp <= now()) { cache.delete(k); return null; } return e.v; },
      put: (k, v, ttl = 600) => { cache.set(k, { v: String(v), exp: now() + ttl * 1000 }); },
      remove: k => { cache.delete(k); }
    })
  };

  // ---- Utilities, ContentService, LockService, Session, Logger
  const Utilities = {
    DigestAlgorithm: { SHA_256: "SHA_256" },
    Charset: { UTF_8: "UTF_8" },
    computeDigest: (alg, value) => signed(crypto.createHash("sha256").update(String(value), "utf8").digest()),
    computeHmacSha256Signature: (value, key) => signed(crypto.createHmac("sha256", String(key)).update(String(value), "utf8").digest()),
    getUuid: () => crypto.randomUUID(),
    formatDate(date, tz, fmt) {
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
        .formatToParts(date).map(x => [x.type, x.value]));
      return fmt.replace("dd", p.day).replace("MM", p.month).replace("yyyy", p.year).replace("HH", p.hour).replace("mm", p.minute).replace("ss", p.second);
    }
  };
  const ContentService = {
    MimeType: { JSON: "JSON" },
    createTextOutput: text => ({ setMimeType() { return this; }, getContent: () => text })
  };
  const LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
  const Session = { getEffectiveUser: () => ({ getEmail: () => ownerEmail }) };
  const Logger = { log: s => { logs.push(String(s)); } };

  const ctx = vm.createContext({ SpreadsheetApp, PropertiesService, CacheService, Utilities, ContentService, LockService, Session, Logger, console, JSON, Math, Object, Array, String, Number, Date, parseInt, parseFloat, isNaN });
  const src = files.map(f => fs.readFileSync(path.join(gsDir, f), "utf8")).join("\n");
  vm.runInContext(src, ctx, { filename: "apps-script" });

  const parse = out => JSON.parse(out.getContent());
  return {
    clock, logs,
    sheetGrid: (name = sheetName) => grids[name],
    sheetNames: () => Object.keys(grids),
    props: () => Object.fromEntries(props),
    get: () => parse(vm.runInContext("doGet()", ctx)),
    call(body) {
      ctx.__req = { postData: { contents: typeof body === "string" ? body : JSON.stringify(body) } };
      const res = parse(vm.runInContext("doPost(__req)", ctx));
      persist();
      return res;
    },
    run(fnName) { const r = vm.runInContext(fnName + "()", ctx); persist(); return r; },
    eval: code => vm.runInContext(code, ctx),
    persist
  };
}

module.exports = { createRuntime };
