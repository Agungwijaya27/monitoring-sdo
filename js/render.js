// Menggambar dashboard timeline (dua panel).

import { BARS } from "./config.js";
import { $, escapeHtml, generateMonthsRange, isBlank, monthToNum, normalizeMonth, safeStorageSet } from "./util.js";
import { state, ALL_POSSIBLE_MONTHS, canEdit } from "./state.js";
import { MAX_MONTH_KEY } from "./config.js";

function ensureTimelineCoversAllProjects() {
  let latestIdx = ALL_POSSIBLE_MONTHS.indexOf(state.maxTimelineMonth);
  state.projects.forEach(p => {
    BARS.forEach(b => {
      if (isBlank(p[b.key + "Text"])) return;
      const idx = ALL_POSSIBLE_MONTHS.indexOf(normalizeMonth(p[b.key + "End"]) || "");
      if (idx > latestIdx) latestIdx = idx;
    });
  });
  const finalEndMonth = ALL_POSSIBLE_MONTHS[Math.max(16, latestIdx)] || "12/27";
  state.MONTHS = generateMonthsRange("12/25", finalEndMonth);
  document.documentElement.style.setProperty("--cols", state.MONTHS.length);
  const sel = $("maxMonthFilter");
  if (Array.from(sel.options).some(o => o.value === finalEndMonth)) sel.value = finalEndMonth;
}

function renderMonthHeaders() {
  ensureTimelineCoversAllProjects();
  const html = state.MONTHS.map(m => `<div class="py-1 border-l border-dashed border-slate-300">${m}</div>`).join("");
  $("leftMonthsHeader").innerHTML = html;
  $("rightMonthsHeader").innerHTML = html;
}

// Kolom grid (1-based) untuk sebuah bulan; bulan di luar timeline dijepit ke tepi
function monthCol(m, fallback) {
  const n = monthToNum(m);
  if (n == null) return fallback;
  const first = monthToNum(state.MONTHS[0]);
  return Math.min(Math.max(n - first, 0), state.MONTHS.length - 1) + 1;
}

function spanOf(start, end) {
  const s = monthCol(start, 1);
  const e = Math.max(s, monthCol(end, s));
  return { s, e };
}

function createBarHTML(text, startMonth, endMonth, bgClass, textClass = "text-white") {
  if (isBlank(text)) return "";
  const { s, e } = spanOf(startMonth, endMonth);
  return `<div class="bar-item ${bgClass} ${textClass} text-[10px]" style="grid-column: ${s} / ${e + 1};">${escapeHtml(text)}</div>`;
}

function statusBadgeHTML(status) {
  const color = status === "On Track" ? "bg-emerald-500" : status === "At Risk" ? "bg-amber-400" : "bg-red-500";
  const label = status === "On Track" || status === "At Risk" ? status : "Off Track";
  return `<div class="flex items-center gap-1 text-[11px] font-semibold text-slate-700"><span class="w-3 h-3 rounded-full ${color} inline-block shadow-xs"></span>${label}</div>`;
}

function renderProjectRow(p, showWaBadge, flash) {
  const hasScore = !isBlank(p.score);
  const hasWa = showWaBadge && !isBlank(p.waBadge);

  const oValid = !isBlank(p.orangeText);
  const gValid = !isBlank(p.greyText);
  const orangeBar = () => createBarHTML(p.orangeText, p.orangeStart, p.orangeEnd, "bg-[#fb923c]", "text-slate-900");
  const greyBar = () => createBarHTML(p.greyText, p.greyStart, p.greyEnd, "bg-slate-200 border border-slate-300", "text-slate-800");
  let middleRowHTML = "";

  if (oValid && gValid) {
    if (monthCol(p.greyStart, 1) > monthCol(p.orangeEnd, 1)) {
      middleRowHTML = `<div class="timeline-grid gap-y-1">${orangeBar()}${greyBar()}</div>`;
    } else {
      middleRowHTML = `<div class="timeline-grid">${greyBar()}</div><div class="timeline-grid">${orangeBar()}</div>`;
    }
  } else if (oValid) {
    middleRowHTML = `<div class="timeline-grid">${orangeBar()}</div>`;
  } else if (gValid) {
    middleRowHTML = `<div class="timeline-grid">${greyBar()}</div>`;
  }

  let redRowHTML = "";
  if (!isBlank(p.redText)) {
    if (p.redText.includes("|")) {
      const items = p.redText.split("|").map(x => x.trim()).filter(Boolean);
      const { s, e } = spanOf(p.redStart, p.redEnd);
      redRowHTML = `<div class="timeline-grid"><div style="grid-column: ${s} / ${e + 1};" class="space-y-1 z-10">${items.map(item => `<div class="bg-[#ff5a5f] text-slate-900 font-bold text-[10px] px-2 py-1 rounded shadow-xs text-center">${escapeHtml(item)}</div>`).join("")}</div></div>`;
    } else {
      redRowHTML = `<div class="timeline-grid">${createBarHTML(p.redText, p.redStart, p.redEnd, "bg-[#ff5a5f]", "text-slate-900")}</div>`;
    }
  }

  const tip = p.updatedAt ? `Terakhir diubah: ${p.updatedAt}${p.updatedBy ? " oleh " + p.updatedBy : ""}` : "Klik untuk edit";

  return `
    <div data-project-id="${escapeHtml(p.id)}" title="${escapeHtml(tip)}" class="${flash ? "row-flash " : ""}group grid grid-cols-[150px_1fr] gap-2 items-start p-2 rounded-xl hover:bg-blue-50/50 ${canEdit() ? "cursor-pointer" : "cursor-default"} transition border border-transparent hover:border-blue-200">
      <div class="pr-2 space-y-1">
        <div class="font-extrabold text-xs text-slate-900 group-hover:text-blue-700 leading-snug">${escapeHtml(p.name || "(Tanpa nama)")}</div>
        ${statusBadgeHTML(p.status)}
        ${hasScore ? `<div class="text-[11px] font-semibold text-slate-600">Score : ${escapeHtml(p.score)}</div>` : ""}
        ${hasWa ? `<div class="inline-block text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">${escapeHtml(p.waBadge)}</div>` : ""}
      </div>
      <div class="relative py-1 space-y-1.5 min-h-[70px]">
        <div class="grid-lines">${state.MONTHS.map(() => `<div class="grid-line"></div>`).join("")}</div>
        <div class="timeline-grid">${createBarHTML(p.blueText, p.blueStart, p.blueEnd, "bg-[#004aad]", "text-white text-[11px]")}</div>
        ${middleRowHTML}
        ${redRowHTML}
      </div>
    </div>
  `;
}

let firstRender = true;
export function renderAll(changedIds) {
  renderMonthHeaders();
  const showWa = $("toggleWaBadge").checked;
  const flashIds = firstRender ? new Set() : (changedIds || new Set());
  firstRender = false;
  const row = p => renderProjectRow(p, showWa, flashIds.has(p.id));
  const empty = `<div class="text-xs text-slate-400 italic p-3">Belum ada project di panel ini.</div>`;
  const leftList = state.projects.filter(p => p.panel !== "right");
  const rightList = state.projects.filter(p => p.panel === "right");
  $("leftProjectsContainer").innerHTML = leftList.length ? leftList.map(row).join("") : empty;
  $("rightProjectsContainer").innerHTML = rightList.length ? rightList.map(row).join("") : empty;
}

export function updateMaxTimelineMonth(val) {
  state.maxTimelineMonth = val;
  safeStorageSet(MAX_MONTH_KEY, val);
  renderAll();
}
