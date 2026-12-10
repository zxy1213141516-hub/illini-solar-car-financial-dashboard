import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as Finance from "../public/finance-model.mjs";
import { financeFixture } from "./helpers/finance-fixture.mjs";
class Element {
  constructor(tag = "div") { this.tagName = tag; this.children = []; this.textContent = ""; this.style = {}; this.value = "All"; this.attrs = {}; this.events = {}; const values = new Set();
    this.classList = { contains: value => values.has(value), add: value => values.add(value), remove: value => values.delete(value) }; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, fn) { this.events[k] = fn; }
  insertBefore(child, before) { this.children.splice(Math.max(0, this.children.indexOf(before)), 0, child); }
}
function setup(responses) {
  const ids = Object.fromEntries(["overview", "vehicles", "data", "osub", "oveh", "oyear", "vyear", "kpis", "cats", "health", "recent", "overviewFunding", "months",
    "dtotal", "overviewDonut", "incomeScope", "modal", "mimg", "mtext", "empty", "checks", "refresh", "update"].map(id => [id, new Element()]));
  ids.overview.children = [new Element(), ids.kpis, ids.cats, ids.health, ids.recent, ids.overviewFunding, ids.months];
  ids.vehicles.children = [new Element()]; ids.data.children = [new Element()]; ids.overview.classList.add("active");
  const nodes = Object.fromEntries(["argo", "brizo", "calypso", "delos"].map(id => [id, new Element()]));
  ids.vehicles.append(...Object.values(nodes));
  const navs = Object.fromEntries(["overview", "vehicles", "data"].map(id => [id, new Element()])), listeners = {}, intervals = [], selection = [];
  const walk = (node, id) => node.id === id ? node : node.children.map(child => walk(child, id)).find(Boolean);
  const document = { hidden: false, createElement: tag => new Element(tag),
    getElementById: id => ids[id] || Object.values(ids).map(node => walk(node, id)).find(Boolean),
    querySelector: selector => { const vehicle = selector.match(/data-v="([^"]+)"/); if (vehicle) return nodes[vehicle[1]];
      const nav = selector.match(/data-p="([^"]+)"/); return nav ? navs[nav[1]] : null; },
    addEventListener: (event, fn) => listeners[event] = fn };
  ids.checks.querySelectorAll = () => selection.map(value => ({ value }));
  for (const nav of Object.values(navs)) nav.click = () => nav.events.click?.();
  const window = { illiniVehicles: ["Argo", "Brizo", "Calypso", "Delos"].map((name, i) =>
    [name.toLowerCase(), name, i + 1, "2026", "Verified generation", "Vehicle description", "https://photos.test/" + name, "https://official.test/" + name]) };
  const calls = [], ctx = vm.createContext({ document, window, Finance, location: { hash: "" }, Intl, Date, console,
    setInterval: fn => intervals.push(fn), fetch: async (url, options) => {
      calls.push({ url, options }); const response = responses.shift(); if (response instanceof Error) throw response;
      return Response.json(response.body || {}, { status: response.status || 200 });
    } });
  const source = readFileSync(new URL("../public/unified-finance.js", import.meta.url), "utf8").replace(/^import \* as Finance from "\.\/finance-model.mjs";\n/, "");
  vm.runInContext(source, ctx);
  return { ids, nodes, document, window, calls, listeners, intervals, selection,
    find: id => document.getElementById(id), text: node => { const read = n => n.textContent + " " + n.children.map(read).join(" "); return read(node); },
    tick: () => new Promise(resolve => setImmediate(resolve)) };
}
test("Overview reads the private source endpoint and shows $10k / $5.5k / $4.5k / 55% with actual sponsor totals", async () => {
  const h = setup([{ body: await financeFixture() }]); h.listeners.DOMContentLoaded(); await h.tick();
  assert.equal(h.calls[0].url, "/api/dashboard-data"); assert.equal(h.calls[0].options.credentials, "same-origin"); assert.equal(h.calls[0].options.cache, "no-store");
  const cards = h.ids.kpis.children.map(node => h.text(node));
  assert.match(cards[0], /\$10,000.00/); assert.match(cards[1], /\$5,500.00/); assert.match(cards[2], /\$4,500.00/); assert.match(cards[3], /55%/);
  assert.match(h.text(h.ids.overviewFunding.children[0]), /\$5,000.00/); assert.match(h.text(h.ids.overviewFunding.children[1]), /\$3,000.00/);
  assert.match(h.text(h.ids.recent), /Encumbered/); assert.match(h.text(h.find("overviewConnection")), /last successful sync/);
  assert.equal(h.ids.months.children.length, 1); assert.match(h.ids.months.children[0].attrs["aria-label"], /Received cash \$5,000.00; Paid expenses \$5,500.00/);
});
test("each vehicle card and dedicated detail uses imported records, authentic asset reference and known budget", async () => {
  const h = setup([{ body: await financeFixture() }]); h.listeners.DOMContentLoaded(); await h.tick();
  assert.match(h.text(h.find("financial-argo")), /\$2,500.00/); assert.match(h.text(h.find("financial-argo")), /\$4,000.00/);
  h.window.openConnectedVehicle("argo"); assert.equal(h.ids.mimg.src, "https://photos.test/Argo");
  assert.match(h.text(h.ids.mtext), /Related transactions/); assert.match(h.text(h.ids.mtext), /Solar Cells/);
  assert.match(h.text(h.ids.mtext), /Uncategorized/); assert.match(h.text(h.ids.mtext), /Partial test records/);
  h.window.openConnectedVehicle("delos"); assert.match(h.text(h.ids.mtext), /\$600.00/); assert.match(h.text(h.ids.mtext), /Encumbered/);
});
test("overview scoping filters budget and expenses without fabricating vehicle sponsorship attribution", async () => {
  const h = setup([{ body: await financeFixture() }]); h.listeners.DOMContentLoaded(); await h.tick();
  h.ids.oveh.value = "Argo"; h.window.renderConnectedOverview();
  assert.match(h.text(h.ids.kpis.children[0]), /\$4,000.00/); assert.match(h.text(h.ids.kpis.children[1]), /\$2,500.00/);
  assert.match(h.ids.incomeScope.textContent, /not attributed/); assert.match(h.ids.months.children[0].attrs["aria-label"], /Received cash Data Pending/);
  h.ids.oyear.value = "2026"; h.ids.oyear.events.change(); assert.equal(h.ids.vyear.value, "2026"); assert.equal(h.ids.months.children.length, 12);
  assert.match(h.ids.months.children[10].attrs["aria-label"], /Paid expenses Data Pending/);
});
test("comparison requires two cars and shows grouped recorded cost/budget data with unavailable category costs", async () => {
  const h = setup([{ body: await financeFixture() }]); h.listeners.DOMContentLoaded(); await h.tick();
  h.selection.push("argo"); h.window.compareConnectedVehicles(); assert.match(h.text(h.ids.empty), /Select at least two/);
  h.selection.push("brizo"); h.window.compareConnectedVehicles();
  assert.match(h.text(h.ids.empty), /\$2,500.00/); assert.match(h.text(h.ids.empty), /\$1,200.00/);
  assert.match(h.text(h.ids.empty), /Electrical component costs\s+Data Pending\s+Data Pending/);
  assert.match(h.text(h.ids.empty), /Historical coverage is unverified/);
});
test("missing historical records remain Data Pending on card, detail and comparison instead of invented zeros", async () => {
  const data = await financeFixture(); data.expenses = data.expenses.filter(row => row.vehicle !== "Argo"); data.budgets = data.budgets.filter(row => row.vehicle !== "Argo");
  const h = setup([{ body: data }]); h.listeners.DOMContentLoaded(); await h.tick();
  assert.match(h.text(h.find("financial-argo")), /Recorded actual cost\s+Data Pending/);
  h.window.openConnectedVehicle("argo"); assert.match(h.text(h.ids.mtext), /Data Pending — no vehicle-specific records/);
  h.selection.push("argo", "brizo"); h.window.compareConnectedVehicles(); assert.match(h.text(h.ids.empty), /Recorded actual cost\s+Data Pending/);
});
test("401/403 clear totals, charts, filters, modal and comparisons; sign-in is platform navigation", async () => {
  const h = setup([{ body: await financeFixture() }, { status: 403 }, { status: 401 }]); h.listeners.DOMContentLoaded(); await h.tick();
  h.window.openConnectedVehicle("argo"); h.selection.push("argo", "brizo"); h.window.compareConnectedVehicles();
  h.ids.refresh.events.click(); await h.tick();
  assert.match(h.text(h.ids.kpis), /Data Pending/); assert.equal(h.ids.recent.children.length, 0); assert.equal(h.ids.months.children.length, 0);
  assert.doesNotMatch(h.text(h.ids.mtext), /2,500/); assert.doesNotMatch(h.text(h.ids.empty), /2,500/); assert.equal(h.ids.osub.children.length, 1);
  h.ids.refresh.events.click(); await h.tick(); const link = h.find("overviewConnection").children.find(node => node.tagName === "a");
  assert.equal(link.target, "_top"); assert.equal(link.href, "/signin-with-chatgpt?return_to=%2F%23overview");
});
test("failed refresh keeps last snapshot with error label; financial descriptions stay text", async () => {
  const data = await financeFixture(); data.expenses[0].description = '<img src=x onerror="steal()">';
  const h = setup([{ body: data }, Error("offline")]); h.listeners.DOMContentLoaded(); await h.tick();
  h.ids.refresh.events.click(); await h.tick(); assert.match(h.text(h.find("overviewConnection")), /Refresh failed/);
  assert.match(h.text(h.ids.kpis), /\$5,500.00/); assert.match(h.text(h.ids.recent), /<img src=x/);
  assert.ok(!readFileSync(new URL("../public/unified-finance.js", import.meta.url), "utf8").includes("innerHTML"));
});
