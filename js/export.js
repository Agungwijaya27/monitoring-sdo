// Ekspor panel dashboard menjadi gambar JPG (html2canvas dimuat dari CDN sebagai variabel global).

import { $ } from "./util.js";
import { toast } from "./ui.js";

export async function exportJPG(target) {
  const map = {
    both: ["captureArea", "Monitoring_Progress_Project_SDO_Full.jpg"],
    left: ["leftPanelCard", "Monitoring_Progress_Project_SDO_Kiri.jpg"],
    right: ["rightPanelCard", "Monitoring_Progress_Project_SDO_Kanan.jpg"]
  };
  const [elId, filename] = map[target] || map.both;
  try {
    const canvas = await window.html2canvas($(elId), { scale: 2, backgroundColor: "#f1f5f9", useCORS: true });
    const link = document.createElement("a");
    link.download = filename;
    link.href = canvas.toDataURL("image/jpeg", 0.95);
    link.click();
  } catch (err) {
    console.error(err);
    toast("Gagal export gambar: " + err.message, "err");
  }
}
