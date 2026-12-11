// Muat data tim hanya untuk sesi yang masih aktif.
import { BACKEND_MODE } from "./config.js";
import { state } from "./state.js";
import { call } from "./api.js";
import { setTeamPreviewData, setTeamPreviewError } from "./team-preview.js";
import { setDailyPreviewData } from "./daily-preview.js";
import { renderAll } from "./render.js";
import { toast, setBadge } from "./ui.js";

let inFlight = null;
let inFlightToken = null;

export async function pullTeam({ notify = false } = {}) {
  const token = state.session?.token;
  if (!token || state.session.mustChange) return;
  if (inFlight && inFlightToken === token) return inFlight;
  const request = (async () => {
    try {
      const data = await call(BACKEND_MODE === "mock" ? "preview_data" : "team_data");
      if (state.session?.token !== token) return;
      state.previewProjects = data.projects || [];
      setTeamPreviewData(data, { preserveFilters: BACKEND_MODE !== "mock" });
      if (BACKEND_MODE === "mock") setDailyPreviewData(data);
      renderAll();
      if (notify) setBadge("Data tim tersinkron", "emerald");
    } catch (err) {
      if (state.session?.token !== token || err.code === "auth") return;
      const message = err.code === "invalid" && BACKEND_MODE !== "mock"
        ? "Koneksi data tim belum diperbarui. Admin perlu memasang Apps Script terbaru."
        : err.message;
      setTeamPreviewError(message);
      if (notify) { setBadge("Data tim gagal dimuat", "red"); toast(message, "warn"); }
    }
  })();
  inFlight = request;
  inFlightToken = token;
  try { await request; }
  finally { if (inFlight === request) { inFlight = null; inFlightToken = null; } }
}
