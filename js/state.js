// State bersama dashboard. Modul lain mengubah nilainya lewat objek `state`
// (variabel yang di-import tidak bisa ditimpa dari modul lain).

import { CACHE_KEY, MAX_MONTH_KEY, FIELDS, MONTH_FIELDS } from "./config.js";
import { generateMonthsRange, normalizeMonth, normalizeScore, safeStorageGet, safeStorageSet } from "./util.js";

export const ALL_POSSIBLE_MONTHS = generateMonthsRange("12/25", "12/29");

export function normalizeProject(raw) {
  const p = { id: String(raw.id == null ? "" : raw.id).trim() };
  FIELDS.forEach(f => {
    let v = raw[f] == null ? "" : String(raw[f]);
    if (MONTH_FIELDS.includes(f)) v = normalizeMonth(v) || v.trim();
    p[f] = v;
  });
  p.score = normalizeScore(p.score);
  if (p.panel !== "right") p.panel = "left";
  p.updatedBy = raw.updatedBy == null ? "" : String(raw.updatedBy);
  p.updatedAt = raw.updatedAt == null ? "" : String(raw.updatedAt);
  return p;
}

function loadCache() {
  try {
    const raw = JSON.parse(safeStorageGet(CACHE_KEY) || "null");
    if (Array.isArray(raw)) return raw.map(normalizeProject).filter(p => p.id);
  } catch (e) {}
  return [];
}

const initialMaxMonth = safeStorageGet(MAX_MONTH_KEY) || "12/27";

export const state = {
  projects: loadCache(),
  maxTimelineMonth: initialMaxMonth,
  MONTHS: generateMonthsRange("12/25", initialMaxMonth),
  serverVersion: 1,        // 1 = Apps Script lama (hanya saveAll), 2 = Apps Script baru (upsert/delete per project)
  pullSeq: 0,              // nomor urut request pull, supaya respons lama tidak menimpa yang baru
  writeGen: 0,             // naik setiap ada penulisan; pull yang dimulai sebelum penulisan diabaikan
  pendingWrites: 0,
  writeChain: Promise.resolve(),
  lastSyncOk: false,
  // State form edit
  modal: { open: false, id: null, isNew: false, base: null, saving: false, deletedRemotely: false }
};

// Titik sambung antar modul tanpa impor melingkar (diisi oleh main.js)
export const hooks = {
  afterApply: (changedIds, sameOrder) => {}
};

export function saveCache() {
  safeStorageSet(CACHE_KEY, JSON.stringify(state.projects));
}
