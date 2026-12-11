// DOM minimal untuk menguji logika UI tanpa browser, jaringan, atau data pribadi.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

class TestDate extends Date {
  constructor(...args) { super(...(args.length ? args : [2026, 11, 4, 12])); }
  static now() { return new TestDate().getTime(); }
}

function setup(file, globals = {}) {
  const nodes = new Map();
  const $ = id => {
    if (!nodes.has(id)) {
      const classes = new Set();
      nodes.set(id, {
        innerHTML: "", textContent: "", value: "", checked: false, required: false,
        dataset: {}, events: {}, open: false,
        classList: {
          add: name => classes.add(name), remove: name => classes.delete(name),
          contains: name => classes.has(name),
          toggle(name, force) {
            const active = force === undefined ? !classes.has(name) : force;
            if (active) classes.add(name); else classes.delete(name);
            return active;
          }
        },
        addEventListener(event, fn) { this.events[event] = fn; },
        querySelectorAll() { return []; }, querySelector() { return null; },
        showModal() { this.open = true; }, close() { this.open = false; }
      });
    }
    return nodes.get(id);
  };
  function form(id, fields) {
    const el = $(id);
    el.elements = Object.fromEntries(fields.map(name => [name, { value: "", checked: false, required: false, innerHTML: "" }]));
    el.reset = () => Object.values(el.elements).forEach(field => { field.value = ""; field.checked = false; });
    return el;
  }
  class TestFormData {
    constructor(el) { this.el = el; }
    get(name) {
      const field = this.el.elements[name];
      return name === "followUpDone" ? (field.checked ? "on" : null) : field.value;
    }
  }
  const ctx = vm.createContext({
    document: { getElementById: $, querySelectorAll: () => [], addEventListener() {}, body: $("testBody"), documentElement: { style: { setProperty() {} } } },
    BACKEND_MODE: "mock", canEdit: () => true, state: { projects: [] }, Date: TestDate,
    location: { hash: "#dashboard" }, URLSearchParams,
    VISIT_PICS: ["Agung Wijaya", "Mutya", "Agung Tri"], FormData: TestFormData, ...globals
  });
  const run = source => vm.runInContext(source, ctx);
  const source = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8")
    .replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, "");
  run(source("js/util.js"));
  run("const esc = escapeHtml;");
  if (file !== "js/project-scope.js") run(source("js/project-scope.js"));
  if (!["js/project-scope.js", "js/activity-links.js"].includes(file)) run(source("js/activity-links.js"));
  run(source(file));
  return { $, ctx, run, source, form, submit: () => run("saveVisit({preventDefault(){}})") };
}

module.exports = { setup };
