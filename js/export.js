// Ekspor panel dashboard menjadi gambar JPG (html2canvas dimuat dari CDN sebagai variabel global).

import { $ } from "./util.js";
import { toast } from "./ui.js";

export async function exportJPG(target) {
  const map = {
    both: ["captureArea", "PRISMA_Monitoring_Billing_Project_Full.jpg"],
    left: ["leftPanelCard", "PRISMA_Monitoring_Billing_Project_Kiri.jpg"],
    right: ["rightPanelCard", "PRISMA_Monitoring_Billing_Project_Kanan.jpg"]
  };
  const [elId, filename] = map[target] || map.both;
  try {
    const canvas = await window.html2canvas($(elId), {
      scale: 2, backgroundColor: getComputedStyle(document.body).backgroundColor, useCORS: true,
      // animasi sorot "baru berubah" jangan ikut terekam di gambar
      onclone: doc => doc.querySelectorAll(".row-flash").forEach(el => el.classList.remove("row-flash"))
    });
    const link = document.createElement("a");
    link.download = filename;
    link.href = canvas.toDataURL("image/jpeg", 0.95);
    link.click();
  } catch (err) {
    console.error(err);
    toast("Gagal export gambar: " + err.message, "err");
  }
}
