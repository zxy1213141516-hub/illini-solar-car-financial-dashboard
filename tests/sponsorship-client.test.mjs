import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { normalizeSponsorships } from "../server/sponsorship-sync.mjs";
import { fixture, now } from "./helpers/sponsorship-fixture.mjs";
class Element {
  constructor(tag = "div") { this.tagName = tag; this.children = []; this.textContent = ""; this.style = {}; this.value = ""; this.attrs = {}; this.events = {}; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, fn) { this.events[k] = fn; }
  insertBefore(child, before) { this.children.splice(Math.max(0, this.children.indexOf(before)), 0, child); }
}
function setup(responses, hash = "#sponsorship") {
  const ids = Object.fromEntries(["sponsorship", "sstats", "srows", "sponsorFunding", "sponsorMonths", "refresh"].map(id => [id, new Element()]));
  ids.sponsorship.children = [new Element(), ids.sstats, ids.srows, ids.sponsorFunding, ids.sponsorMonths];
  ids.sponsorship.classList = { contains: () => true };
  const refresh = new Element("button"), nav = new Element("button"), listeners = {}, intervals = [];
  ids.sponsorship.querySelector = () => refresh;
  const walk = (node, id) => node.id === id ? node : node.children.map(child => walk(child, id)).find(Boolean);
  const document = { hidden: false, createElement: tag => new Element(tag),
    getElementById: id => ids[id] || walk(ids.sponsorship, id), querySelector: () => nav,
    addEventListener: (event, fn) => listeners[event] = fn };
  nav.click = () => nav.events.click?.();
  const window = {}, calls = [];
  const ctx = vm.createContext({ document, window, location: { hash }, Intl, Date, console,
    setInterval: fn => intervals.push(fn), fetch: async (url, options) => {
      calls.push({ url, options }); const response = responses.shift();
      if (response instanceof Error) throw response;
      return Response.json(response.body || {}, { status: response.status || 200 });
    } });
  vm.runInContext(readFileSync(new URL("../public/sponsorship-integration.js", import.meta.url), "utf8"), ctx);
  const text = node => node.textContent + " " + node.children.map(text).join(" ");
  return { ids, document, window, listeners, nav, refresh, calls, intervals, text,
    find: id => document.getElementById(id), tick: () => new Promise(resolve => setImmediate(resolve)) };
}
async function data(input = fixture()) {
  const { payload } = await normalizeSponsorships(input, now);
  return { ...payload, status: "connected", lastSuccessfulSync: new Date(now).toISOString(), sourceUpdatedAt: input.lastUpdated };
}
test("four filtered summary cards reconcile to imported rows; pending and in-kind never inflate received cash", async () => {
  const h = setup([{ body: await data() }]); h.listeners.DOMContentLoaded(); await h.tick();
  assert.equal(h.ids.sstats.children.length, 4); assert.equal(h.ids.srows.children.length, 4);
  assert.match(h.text(h.ids.sstats.children[0]), /\$5,000.00/); assert.match(h.text(h.ids.sstats.children[1]), /\$3,000.00/);
  assert.match(h.text(h.ids.sstats.children[2]), /\$1,500.00/); assert.match(h.text(h.ids.sstats.children[3]), /\$800.00/);
  assert.match(h.text(h.find("sponsorshipConnection")), /FICTIONAL TEST DATA/);
  assert.equal(h.calls[0].url, "/api/sponsorship"); assert.equal(h.calls[0].options.credentials, "same-origin");
  assert.equal(h.calls[0].options.cache, "no-store");
});
test("type/status/sponsor/search filters drive cards, register and chart together", async () => {
  const h = setup([{ body: await data() }]); h.listeners.DOMContentLoaded(); await h.tick();
  h.find("sponsorType").value = "Cash"; h.window.renderConnectedSponsorship(); assert.equal(h.ids.srows.children.length, 2);
  assert.match(h.text(h.ids.sstats.children[0]), /\$5,000.00/); assert.match(h.text(h.ids.sstats.children[2]), /\$0.00/);
  h.find("sponsorStatus").value = "Pending"; h.window.renderConnectedSponsorship(); assert.equal(h.ids.srows.children.length, 1);
  assert.match(h.text(h.ids.sstats.children[0]), /\$0.00/); assert.match(h.text(h.ids.sponsorMonths), /No received contributions/);
  h.find("sponsorFilter").value = "Fictional Cash Partner A"; h.window.renderConnectedSponsorship();
  assert.match(h.text(h.ids.srows), /No sponsorship records match/);
  h.find("sponsorType").value = ""; h.find("sponsorStatus").value = ""; h.find("sponsorFilter").value = "";
  h.find("sponsorSearch").value = "TEST-S003"; h.window.renderConnectedSponsorship();
  assert.equal(h.ids.srows.children.length, 1); assert.match(h.text(h.ids.sstats.children[2]), /\$1,500.00/);
});
test("sorting is numeric for amounts and uses activity date; received chart uses Received Date, not commitment", async () => {
  const input = fixture(); input.sponsorships[0]["Commitment Date"] = "2026-09-01";
  const h = setup([{ body: await data(input) }]); h.listeners.DOMContentLoaded(); await h.tick();
  assert.equal(h.ids.srows.children[0].children[0].textContent, "TEST-S004");
  h.find("sponsorSort").value = "amount-desc"; h.window.renderConnectedSponsorship();
  assert.equal(h.ids.srows.children[0].children[4].textContent, "$5,000.00");
  h.find("sponsorSort").value = "amount-asc"; h.window.renderConnectedSponsorship();
  assert.equal(h.ids.srows.children[0].children[4].textContent, "$800.00");
  assert.equal(h.ids.sponsorMonths.children.length, 1);
  const group = h.ids.sponsorMonths.children[0]; assert.match(group.attrs["aria-label"], /2026-10: cash received \$5,000.00/);
  assert.match(group.attrs["aria-label"], /in-kind received estimate \$1,500.00/);
  assert.equal(group.children[0].style.height, "100%"); assert.equal(group.children[1].style.height, "30%");
});
test("auth failures clear private rows, names, charts and timestamps; sign-in returns to Sponsorship", async () => {
  const h = setup([{ body: await data() }, { status: 403 }, { status: 401 }]);
  h.listeners.DOMContentLoaded(); await h.tick(); h.refresh.onclick(); await h.tick();
  assert.match(h.text(h.ids.srows), /No synchronized test data/); assert.equal(h.ids.sponsorMonths.children.length, 0);
  assert.equal(h.find("sponsorFilter").children.length, 1); assert.doesNotMatch(h.text(h.find("sponsorshipConnection")), /2026/);
  h.refresh.onclick(); await h.tick();
  const link = h.find("sponsorshipConnection").children.find(node => node.tagName === "a");
  assert.equal(link.target, "_top"); assert.equal(link.href, "/signin-with-chatgpt?return_to=%2F%23sponsorship");
});
test("failed refresh retains last good snapshot; awaiting first sync is not a zero donation total", async () => {
  const h = setup([{ body: await data() }, Error("offline")]); h.listeners.DOMContentLoaded(); await h.tick();
  h.refresh.onclick(); await h.tick(); assert.equal(h.ids.srows.children.length, 4);
  assert.match(h.text(h.find("sponsorshipConnection")), /Connection failed/);
  const waiting = setup([{ body: { dataMode: "fictional-test", status: "awaiting-first-sync", sponsorships: [], lastSuccessfulSync: null } }]);
  waiting.listeners.DOMContentLoaded(); await waiting.tick(); assert.match(waiting.text(waiting.ids.sstats), /Data Pending/);
  const input = fixture(); input.sponsorships = [];
  const empty = setup([{ body: await data(input) }]); empty.listeners.DOMContentLoaded(); await empty.tick();
  assert.equal(empty.ids.sstats.children.length, 4); assert.match(empty.text(empty.ids.sstats.children[0]), /\$0.00/);
});
test("untrusted sponsor names and descriptions are text; global refresh and visible-page poll use the new endpoint", async () => {
  const input = fixture(); input.sponsorships[0].Sponsor = '<img src=x onerror="steal()">';
  const h = setup([{ body: await data(input) }, { body: await data(input) }, { body: await data(input) }]);
  h.listeners.DOMContentLoaded(); await h.tick();
  h.find("sponsorSort").value = "amount-desc"; h.window.renderConnectedSponsorship();
  const name = h.ids.srows.children[0].children[1]; assert.match(name.textContent, /<img src=x/); assert.equal(name.children.length, 0);
  h.ids.refresh.events.click(); await h.tick(); h.intervals[0](); await h.tick(); assert.equal(h.calls.length, 3);
  const source = readFileSync(new URL("../public/sponsorship-integration.js", import.meta.url), "utf8");
  assert.ok(!source.includes("innerHTML")); assert.ok(!source.includes("SYNC_SECRET"));
});
