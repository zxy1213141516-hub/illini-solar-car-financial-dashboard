import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { reconcileBudgets } from "../server/budget-sync.mjs";
class Element {
  constructor(tag = "div") { this.tagName = tag; this.children = []; this.textContent = ""; this.style = {}; this.value = ""; this.attrs = {}; this.events = {}; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, fn) { this.events[k] = fn; }
  insertBefore(child, before) { this.children.splice(Math.max(0, this.children.indexOf(before)), 0, child); }
}
function setup(responses, hash = "#budgets") {
  const ids = Object.fromEntries(["budgets", "bcards", "enc", "refresh"].map(id => [id, new Element()]));
  ids.budgets.children = [new Element(), ids.bcards, ids.enc];
  ids.budgets.classList = { contains: () => true };
  const nav = new Element(), open = new Element(), listeners = {}, intervals = [];
  const walk = (node, id) => node.id === id ? node : node.children.map(child => walk(child, id)).find(Boolean);
  const document = { hidden: false,
    getElementById: id => ids[id] || walk(ids.budgets, id), createElement: tag => new Element(tag),
    querySelector: () => nav, querySelectorAll: () => [open], addEventListener: (event, fn) => listeners[event] = fn };
  nav.click = () => nav.events.click?.();
  const window = {}, calls = [];
  const ctx = vm.createContext({ document, window, location: { hash }, Intl, Date, console,
    setInterval: fn => intervals.push(fn), fetch: async (url, options) => {
      calls.push({ url, options }); const response = responses.shift();
      if (response instanceof Error) throw response;
      return Response.json(response.body || {}, { status: response.status || 200 });
    } });
  vm.runInContext(readFileSync(new URL("../public/budgets-integration.js", import.meta.url), "utf8"), ctx);
  const text = node => node.textContent + " " + node.children.map(text).join(" ");
  const tick = () => new Promise(resolve => setImmediate(resolve));
  return { ids, document, window, listeners, nav, open, intervals, calls, tick, text,
    find: id => document.getElementById(id), panel: () => document.getElementById("budgetConnection") };
}
function data(statuses = false) {
  const budgets = [["a", "Electrical", "Argo", 400000], ["b", "Mechanical", "Brizo", 200000],
    ["c", "Electrical", "Calypso", 300000], ["d", "Operations", "Delos", 100000]]
    .map(([id, subteam, vehicle, amountCents]) => ({ id, subteam, vehicle, amountCents, startDate: "2026-01-01", endDate: "2026-12-31" }));
  const expenses = budgets.map((b, i) => ({ id: "tx" + i, subteam: b.subteam, vehicle: b.vehicle, date: "2026-10-01",
    amountCents: [250000, 120000, 180000, 60000][i], status: statuses ? (i === 1 ? "Encumbered" : "Paid") : "Not provided" }));
  return { dataMode: "fictional-test", status: "connected", budgets, totalCents: 1000000,
    lastSuccessfulSync: "2026-10-21T00:00:00Z", sourceUpdatedAt: "2026-10-21T00:00:00Z",
    ...reconcileBudgets(budgets, expenses), expenseConnection: { available: true, lastSuccessfulSync: "2026-10-21T00:00:00Z" } };
}
test("budget view shows $10,000, four separate allocations, sync labels and unknown $6,100", async () => {
  const h = setup([{ body: data() }]); h.listeners.DOMContentLoaded(); await h.tick();
  assert.equal(h.ids.bcards.children.length, 4); assert.match(h.text(h.find("budgetSummary")), /\$10,000.00/);
  assert.match(h.text(h.find("budgetSummary")), /Data incomplete/); assert.match(h.text(h.panel()), /\$6,100.00/);
  assert.match(h.text(h.panel()), /FICTIONAL TEST DATA/); assert.match(h.text(h.panel()), /last successful sync/);
  assert.equal(h.calls[0].url, "/api/budgets"); assert.equal(h.calls[0].options.credentials, "same-origin");
  assert.equal(h.calls[0].options.cache, "no-store");
  assert.ok(h.ids.bcards.children.every(card => h.text(card).includes("Data Pending")));
});
test("subteam/vehicle/period filters reconcile cards and summary without other demo datasets", async () => {
  const h = setup([{ body: data(true) }]); h.listeners.DOMContentLoaded(); await h.tick();
  h.find("bsub").value = "Electrical"; h.window.renderConnectedBudgets();
  assert.equal(h.ids.bcards.children.length, 2); assert.match(h.text(h.find("budgetSummary")), /\$7,000.00/);
  assert.match(h.text(h.find("budgetSummary")), /\$4,300.00/);
  h.find("bvehicle").value = "Argo"; h.window.renderConnectedBudgets();
  assert.equal(h.ids.bcards.children.length, 1); assert.match(h.text(h.find("budgetSummary")), /\$1,500.00/);
  h.find("bperiod").value = "missing"; h.window.renderConnectedBudgets(); assert.match(h.text(h.ids.bcards), /No budget allocations match/);
});
test("auth failures hide budgets; sign-in navigates through platform with budget return path", async () => {
  for (const status of [401, 403]) {
    const h = setup([{ status }]); h.listeners.DOMContentLoaded(); await h.tick();
    assert.match(h.text(h.ids.bcards), /Data Pending/); assert.doesNotMatch(h.text(h.ids.bcards), /4,000/);
    assert.match(h.text(h.panel()), status === 401 ? /Sign-in required/ : /not on the approved/);
    if (status === 401) {
      const link = h.panel().children.find(node => node.tagName === "a");
      assert.equal(link.target, "_top"); assert.equal(link.href, "/signin-with-chatgpt?return_to=%2F%23budgets");
    }
  }
});
test("refresh failure retains prior snapshot and timestamp; auth loss clears them", async () => {
  const h = setup([{ body: data() }, Error("offline"), { status: 403 }]); h.listeners.DOMContentLoaded(); await h.tick();
  h.find("budgetRefresh").onclick(); await h.tick(); assert.equal(h.ids.bcards.children.length, 4);
  assert.match(h.text(h.panel()), /Connection failed/);
  h.find("budgetRefresh").onclick(); await h.tick(); assert.match(h.text(h.ids.bcards), /Data Pending/);
  assert.doesNotMatch(h.text(h.panel()), /2026/);
});
test("missing expense connection differs from synced zero and pending first budget sync", async () => {
  const missing = data(); Object.assign(missing, reconcileBudgets(missing.budgets, null)); missing.expenseConnection.available = false;
  const h = setup([{ body: missing }]); h.listeners.DOMContentLoaded(); await h.tick();
  assert.match(h.text(h.panel()), /Expense data unavailable/); assert.match(h.text(h.find("budgetSummary")), /Data Pending/);
  const h2 = setup([{ body: { dataMode: "fictional-test", status: "awaiting-first-sync", budgets: [], lastSuccessfulSync: null } }]);
  h2.listeners.DOMContentLoaded(); await h2.tick(); assert.match(h2.text(h2.panel()), /Waiting for the first/);
});
test("malicious labels stay text; alerts and progress are bounded even above 100% or with zero budget", async () => {
  const f = data(true); f.budgets[0].subteam = '<img src=x onerror="steal()">'; f.allocations[0].subteam = f.budgets[0].subteam;
  Object.assign(f.allocations[0], { amountCents: 100000, paidCents: 250000, utilization: 2.5, remainingCents: -150000 });
  const h = setup([{ body: f }]); h.listeners.DOMContentLoaded(); await h.tick();
  const card = h.ids.bcards.children[0]; assert.match(h.text(card), /<img src=x/); assert.match(h.text(card), /Overspent/);
  const track = card.children.find(node => node.attrs.role === "progressbar");
  assert.equal(track.attrs["aria-valuenow"], "100"); assert.equal(track.children[0].style.width, "100%");
  assert.equal(card.children[0].children[0].children[0].children.length, 0);
});
