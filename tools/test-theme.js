const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "../js/theme.js"), "utf8");

function boot({ saved = null, dark = false, blocked = false, ready = false } = {}) {
  const store = { prisma_theme: saved }, events = {};
  const media = { matches: dark, addEventListener(type, fn) { this.change = fn; } };
  const buttons = [0, 1].map(() => ({ label: {}, attrs: {}, events: {}, setAttribute(key, value) { this.attrs[key] = value; }, querySelector() { return this.label; }, addEventListener(key, fn) { this.events[key] = fn; } }));
  const doc = { documentElement: { dataset: {} }, readyState: ready ? "complete" : "loading", querySelectorAll: () => doc.readyState === "loading" ? [] : buttons, addEventListener(key, fn) { events[key] = fn; } };
  vm.runInNewContext(source, {
    document: doc, window: { matchMedia: () => media },
    localStorage: {
      getItem(key) { if (blocked) throw Error("Storage blocked"); return store[key]; },
      setItem(key, value) { if (blocked) throw Error("Storage blocked"); store[key] = value; }
    }
  });
  const initial = doc.documentElement.dataset.theme;
  if (!ready) { doc.readyState = "interactive"; events.DOMContentLoaded(); }
  return { initial, theme: () => doc.documentElement.dataset.theme, media, buttons, store };
}

test("tema: pilihan tersimpan diterapkan sebelum DOM selesai dimuat", () => {
  assert.equal(boot({ saved: "dark" }).initial, "dark");
  assert.equal(boot({ saved: "light", dark: true }).initial, "light");
});
test("tema: kunjungan pertama mengikuti preferensi perangkat", () => {
  assert.equal(boot({ dark: true }).theme(), "dark");
  assert.equal(boot({ dark: false }).theme(), "light");
});
test("tema: nilai penyimpanan yang tidak dikenal diabaikan", () => {
  assert.equal(boot({ saved: "invalid", dark: true }).theme(), "dark");
});
test("tema: kedua tombol, label, dan nama aksesibel tetap sinkron", () => {
  const t = boot(); t.buttons[0].events.click();
  assert.equal(t.theme(), "dark");
  for (const button of t.buttons) {
    assert.equal(button.label.textContent, "Terang");
    assert.equal(button.attrs["aria-label"], "Aktifkan tema terang");
  }
  t.buttons[1].events.click(); assert.equal(t.theme(), "light");
});
test("tema: pilihan pengguna bertahan setelah halaman dimuat ulang", () => {
  const t = boot(); t.buttons[0].events.click();
  assert.equal(boot({ saved: t.store.prisma_theme }).theme(), "dark");
});
test("tema: masih bisa diganti saat localStorage dibatasi", () => {
  const t = boot({ blocked: true });
  assert.doesNotThrow(() => t.buttons[0].events.click());
  assert.equal(t.theme(), "dark");
});
test("tema: perubahan perangkat berlaku sampai pengguna memilih manual", () => {
  const t = boot(); t.media.change({ matches: true }); assert.equal(t.theme(), "dark");
  t.buttons[0].events.click(); t.media.change({ matches: true }); assert.equal(t.theme(), "light");
});
test("tema: kontrol dapat diinisialisasi setelah DOM sudah siap", () => {
  const t = boot({ saved: "dark", ready: true });
  assert.equal(t.buttons[0].label.textContent, "Terang");
  t.buttons[0].events.click(); assert.equal(t.theme(), "light");
});
