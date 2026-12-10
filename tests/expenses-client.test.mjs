import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Small DOM harness tests the actual page controller without adding a browser
// automation path when the managed preview supervisor is unavailable.
class Element {
  constructor(tag = "div") { this.tagName = tag; this.children = []; this.textContent = ""; this.style = {}; this.value = ""; this.attrs = {}; this.events = {}; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, fn) { this.events[k] = fn; }
  insertBefore(child, before) { this.children.splice(Math.max(0, this.children.indexOf(before)), 0, child); }
}
function setup(responses) {
  const ids = Object.fromEntries(["expenses", "search", "esub", "eveh", "estat", "erows", "refresh"].map(x => [x, new Element()]));
  for (const id of ["esub", "eveh", "estat"]) ids[id].value = "All";
  ids.expenses.children = [new Element(), new Element()];
  ids.expenses.classList = { contains: () => true };
  const exportButton = new Element("button"), nav = new Element("button"), listeners = {};
  ids.expenses.querySelector = () => exportButton;
  const walk = (node, id) => node.id === id ? node : node.children.map(c => walk(c, id)).find(Boolean);
  const document = {
    hidden: false,
    getElementById: id => ids[id] || walk(ids.expenses, id),
    createElement: tag => new Element(tag),
    querySelector: () => nav,
    addEventListener: (event, fn) => listeners[event] = fn,
  };
  const window = {};
  const calls = [];
  const ctx = vm.createContext({
    document, window, location: { hash: "" }, setInterval() {},
    fetch: async (url, options) => { calls.push({ url, options }); const r = responses.shift(); if (r instanceof Error) throw r; return Response.json(r.body || {}, { status: r.status || 200 }); },
    Intl, Date, console,
  });
  vm.runInContext(readFileSync(new URL("../public/expenses-integration.js", import.meta.url), "utf8"), ctx);
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const text = node => node.textContent + node.children.map(text).join(" ");
  return { ids, document, window, listeners, exportButton, calls, tick, text, panel: () => document.getElementById("expenseConnection") };
}
const data = () => ({
  dataMode: "fictional-test", status: "connected",
  lastSuccessfulSync: "2026-10-21T00:00:00Z", sourceUpdatedAt: "2026-10-20T23:59:00Z",
  expenses: [
    { id: "a", date: "2026-10-01", description: "Solar Cells", amountCents: 250000, subteam: "Electrical", vehicle: "Argo", category: "Uncategorized", status: "Not provided" },
    { id: "b", date: "2026-10-05", description: "Carbon Fiber", amountCents: 120000, subteam: "Mechanical", vehicle: "Brizo", category: "Uncategorized", status: "Not provided" },
    { id: "c", date: "2026-10-10", description: "Battery Components", amountCents: 180000, subteam: "Electrical", vehicle: "Calypso", category: "Uncategorized", status: "Not provided" },
    { id: "d", date: "2026-10-15", description: "Testing Equipment", amountCents: 60000, subteam: "Operations", vehicle: "Delos", category: "Uncategorized", status: "Not provided" },
  ],
});
test("client displays fixture, correct column order, aggregate and all vehicle options", async () => {
  const h = setup([{ body: data() }]); h.listeners.DOMContentLoaded(); await h.tick();
  assert.equal(h.ids.erows.children.length, 4);
  assert.equal(h.ids.erows.children[0].children[3].textContent, "Electrical");
  assert.equal(h.ids.erows.children[0].children[7].textContent, "$2,500.00");
  assert.match(h.text(h.panel()), /\$6,100.00/);
  assert.match(h.text(h.panel()), /FICTIONAL TEST DATA/);
  assert.equal(h.ids.eveh.children.length, 5);
  assert.equal(h.calls[0].options.cache, "no-store");
  assert.equal(h.calls[0].options.credentials, "same-origin");
});
test("search, vehicle, subteam and status filters apply only to the imported rows", async () => {
  const h = setup([{ body: data() }]); h.listeners.DOMContentLoaded(); await h.tick();
  h.ids.esub.value = "Electrical"; h.window.renderConnectedExpenses();
  assert.equal(h.ids.erows.children.length, 2); assert.match(h.text(h.panel()), /\$4,300.00/);
  h.ids.eveh.value = "Argo"; h.window.renderConnectedExpenses();
  assert.equal(h.ids.erows.children.length, 1); assert.match(h.text(h.panel()), /\$2,500.00/);
  h.ids.search.value = "nothing"; h.window.renderConnectedExpenses();
  assert.match(h.text(h.ids.erows), /No synchronized test records match/);
  h.ids.search.value = ""; h.ids.estat.value = "Paid"; h.window.renderConnectedExpenses();
  assert.match(h.text(h.ids.erows), /No synchronized test records match/);
});
test("401/403 show no data and correct sign-in/permission state", async () => {
  for (const status of [401, 403]) {
    const h = setup([{ status }]); h.listeners.DOMContentLoaded(); await h.tick();
    assert.match(h.text(h.ids.erows), /No synchronized test data available/);
    assert.match(h.text(h.panel()), status === 401 ? /Sign-in required/ : /not on the approved reader list/);
    if (status === 401) {
      const a = h.panel().children.find(x => x.tagName === "a");
      assert.equal(a.target, "_top"); assert.ok(a.href.startsWith("/signin-with-chatgpt?return_to="));
    }
  }
});
test("failed refresh retains last snapshot and its timestamp; auth loss clears it", async () => {
  const h = setup([{ body: data() }, new Error("offline"), { status: 403 }]);
  h.listeners.DOMContentLoaded(); await h.tick();
  h.exportButton.onclick(); await h.tick();
  assert.equal(h.ids.erows.children.length, 4); assert.match(h.text(h.panel()), /Connection failed/);
  h.exportButton.onclick(); await h.tick();
  assert.match(h.text(h.ids.erows), /No synchronized test data available/);
  assert.doesNotMatch(h.text(h.panel()), /2026/);
});
test("awaiting-first-sync is different from an empty connected snapshot", async () => {
  const h = setup([{ body: { dataMode: "fictional-test", status: "awaiting-first-sync", expenses: [], lastSuccessfulSync: null } }]);
  h.listeners.DOMContentLoaded(); await h.tick();
  assert.match(h.text(h.panel()), /Waiting for the first successful/);
  assert.match(h.text(h.panel()), /Not yet synchronized/);
});
test("transaction text is rendered as text, not interpreted as HTML", async () => {
  const f = data(); f.expenses[0].description = '<img src=x onerror="steal()">';
  const h = setup([{ body: f }]); h.listeners.DOMContentLoaded(); await h.tick();
  const description = h.ids.erows.children[0].children[2];
  assert.equal(description.textContent, '<img src=x onerror="steal()">');
  assert.equal(description.children.length, 0);
});
