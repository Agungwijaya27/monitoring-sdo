// Dijalankan sebelum stylesheet agar tema tersimpan langsung dipakai saat halaman dibuka.
(() => {
  const key = "prisma_theme";
  const root = document.documentElement;
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  let preference = null;
  try {
    const saved = localStorage.getItem(key);
    if (saved === "light" || saved === "dark") preference = saved;
  } catch (_) { /* Tema tetap dapat diganti jika penyimpanan browser dibatasi. */ }

  function applyTheme(theme) {
    root.dataset.theme = theme;
    const action = theme === "dark" ? "terang" : "gelap";
    document.querySelectorAll("[data-theme-toggle]").forEach(button => {
      button.setAttribute("aria-label", "Aktifkan tema " + action);
      button.title = "Aktifkan tema " + action;
      button.querySelector("[data-theme-label]").textContent = theme === "dark" ? "Terang" : "Gelap";
    });
  }

  applyTheme(preference || (systemTheme.matches ? "dark" : "light"));

  function initThemeControls() {
    applyTheme(root.dataset.theme);
    document.querySelectorAll("[data-theme-toggle]").forEach(button => {
      button.addEventListener("click", () => {
        preference = root.dataset.theme === "dark" ? "light" : "dark";
        applyTheme(preference);
        try { localStorage.setItem(key, preference); } catch (_) {}
      });
    });
  }

  systemTheme.addEventListener("change", e => {
    if (!preference) applyTheme(e.matches ? "dark" : "light");
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initThemeControls, { once: true });
  else initThemeControls();
})();
