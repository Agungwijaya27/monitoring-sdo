// Lencana status sinkronisasi dan toast.

import { $, timeStr } from "./util.js";
import { state } from "./state.js";

export function setBadge(text, color) {
  const styles = {
    emerald: "bg-emerald-100 text-emerald-800 border-emerald-300",
    blue: "bg-blue-100 text-blue-800 border-blue-300",
    amber: "bg-amber-100 text-amber-800 border-amber-300",
    red: "bg-red-100 text-red-800 border-red-300"
  };
  const badge = $("syncStatusBadge");
  badge.className = "text-[11px] font-semibold px-2.5 py-0.5 rounded-full border " + (styles[color] || styles.emerald);
  badge.textContent = text;
}

export function refreshIdleBadge() {
  if (state.pendingWrites > 0) return;
  if (state.lastSyncOk) setBadge("🟢 Tersinkron dengan Google Sheets · " + timeStr(), "emerald");
}

let toastTimer = null;
export function toast(msg, type = "ok") {
  const el = $("toast");
  const styles = {
    ok: "bg-emerald-600 text-white",
    warn: "bg-amber-500 text-slate-900",
    err: "bg-red-600 text-white"
  };
  el.className = "no-export fixed bottom-4 right-4 z-[60] max-w-sm text-xs font-semibold px-4 py-3 rounded-lg shadow-lg " + (styles[type] || styles.ok);
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), type === "err" ? 7000 : 3500);
}
