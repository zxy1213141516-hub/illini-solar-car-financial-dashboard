import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
function setup({ mobile = true } = {}) {
  const listeners = {}, frames = [], mediaEvents = {}, observers = [];
  let active;
  class Element {
    constructor(tag = "div") {
      this.tagName = tag.toUpperCase(); this.children = []; this.parent = null; this.style = {}; this.attrs = {}; this.events = {}; this.inert = false;
      this.textContent = ""; this.hidden = false; this.isConnected = true; this.clientWidth = 0; this.scrollWidth = 0;
      const names = new Set(); this.classList = { contains: value => names.has(value), add: value => names.add(value), remove: value => names.delete(value),
        toggle: (value, force) => { const on = force === undefined ? !names.has(value) : force; if (on) names.add(value); else names.delete(value); return on; } };
    }
    append(...nodes) { for (const node of nodes) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1); node.parent = this; this.children.push(node); } }
    replaceChildren(...nodes) { this.children.forEach(node => node.parent = null); this.children = []; this.append(...nodes); }
    setAttribute(key, value) { this.attrs[key] = value; }
    removeAttribute(key) { delete this.attrs[key]; }
    addEventListener(key, fn) { this.events[key] = fn; }
    focus() { active = this; }
    contains(node) { return this === node || this.children.some(child => child.contains(node)); }
    closest(selector) {
      if (selector === "[hidden]") return this.hidden ? this : this.parent?.closest(selector);
      if (selector === "article") return this.tagName === "ARTICLE" ? this : this.parent?.closest(selector);
      if (selector === ".vehicle") return this.vehicle ? this : this.parent?.closest(selector);
      if (selector === "a") return this.tagName === "A" ? this : this.parent?.closest(selector);
      if (selector === "button") return this.tagName === "BUTTON" ? this : this.parent?.closest(selector);
      return null;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    querySelectorAll(selector) {
      const descendants = this.children.flatMap(child => [child, ...child.querySelectorAll("*")]);
      if (selector === "*") return descendants;
      if (selector.includes("button:not")) return descendants.filter(node => node.tagName === "BUTTON");
      if (selector === "h2" || selector === "h3") return descendants.filter(node => node.tagName === selector.toUpperCase());
      if (selector === "details.source-details") return descendants.filter(node => node.tagName === "DETAILS" && node.className === "source-details");
      if (selector === ".vehicle-details") return descendants.filter(node => node.detailsButton);
      return [];
    }
  }
  const ids = Object.fromEntries(["side", "menu", "navBackdrop", "modal", "close", "sideClose", "mtext", "overviewConnection"].map(id => [id, new Element()]));
  const body = new Element("body"), main = new Element("main"), heading = new Element("h1"), navs = [new Element("button"), new Element("button")];
  ids.menu.tagName = ids.close.tagName = ids.sideClose.tagName = "BUTTON";
  main.append(ids.menu, heading); ids.side.append(ids.sideClose, ...navs); ids.modal.append(ids.close, ids.mtext);
  body.append(main, ids.side, ids.navBackdrop, ids.modal, ids.overviewConnection);
  const scroller = new Element(); scroller.clientWidth = 300; scroller.scrollWidth = 700; main.append(scroller);
  const vehicle = new Element("article"), details = new Element("button"); vehicle.vehicle = true; details.detailsButton = true; vehicle.append(details); main.append(vehicle);
  const media = { matches: mobile, addEventListener: (event, fn) => mediaEvents[event] = fn };
  const document = { body, createElement: tag => new Element(tag),
    get activeElement() { return active; }, getElementById: id => ids[id] || null,
    querySelector: selector => selector === ".main" ? main : selector === ".page.active h1" ? heading : null,
    querySelectorAll: selector => selector === ".nav button" ? navs : selector === ".tw" ? [scroller] : body.querySelectorAll(selector),
    addEventListener: (event, fn) => listeners[event] = fn };
  const scrolls = [], windowEvents = {}, window = { scrollY: 185, matchMedia: () => media,
    scrollTo: options => scrolls.push(options), addEventListener: (event, fn) => windowEvents[event] = fn };
  class Observer { constructor(fn) { this.fn = fn; observers.push(this); } observe() {} }
  const ctx = vm.createContext({ document, window, MutationObserver: Observer, ResizeObserver: Observer,
    requestAnimationFrame: fn => frames.push(fn), console });
  vm.runInContext(readFileSync(new URL("../public/mobile-layout.js", import.meta.url), "utf8"), ctx);
  const flush = () => { let n = 0; while (frames.length && n++ < 20) frames.shift()(); assert.ok(n < 20, "observer must settle"); };
  const refresh = () => { observers[1].fn(); flush(); };
  const key = (key, shiftKey = false) => { const event = { key, shiftKey, prevented: false, preventDefault() { this.prevented = true; } }; listeners.keydown(event); return event; };
  active = ids.menu; listeners.DOMContentLoaded();
  return { ids, body, main, heading, navs, media, mediaEvents, windowEvents, document, details, vehicle, scrolls, scroller, Element, observers, flush, refresh, key, listeners };
}
test("mobile menu locks background, shows backdrop, and outside tap restores scroll and focus", () => {
  const h = setup(); assert.equal(h.ids.side.inert, true); assert.equal(h.ids.navBackdrop.hidden, true);
  h.ids.menu.events.click(); assert.equal(h.ids.side.classList.contains("open"), true); assert.equal(h.main.inert, true);
  assert.equal(h.ids.menu.attrs["aria-expanded"], "true"); assert.equal(h.ids.side.attrs["aria-modal"], "true");
  assert.equal(h.body.style.position, "fixed"); assert.equal(h.document.activeElement, h.ids.sideClose);
  h.ids.navBackdrop.events.click(); assert.equal(h.main.inert, false); assert.equal(h.ids.side.inert, true);
  assert.equal(h.ids.navBackdrop.hidden, true); assert.equal(h.document.activeElement, h.ids.menu); assert.equal(h.scrolls.at(-1).top, 185);
});
test("Escape and Tab keep navigation focus inside the open drawer", () => {
  const h = setup(); h.ids.menu.events.click();
  h.navs.at(-1).focus(); assert.equal(h.key("Tab").prevented, true); assert.equal(h.document.activeElement, h.ids.sideClose);
  assert.equal(h.key("Tab", true).prevented, true); assert.equal(h.document.activeElement, h.navs.at(-1));
  h.key("Escape"); assert.equal(h.ids.side.classList.contains("open"), false); assert.equal(h.document.activeElement, h.ids.menu);
});
test("page selection resets page scroll and desktop resize removes drawer-only restrictions", () => {
  const h = setup(); h.ids.menu.events.click(); h.navs[0].events.click();
  assert.equal(h.scrolls.at(-1).top, 0); assert.equal(h.document.activeElement, h.heading);
  h.ids.menu.events.click(); h.media.matches = false; h.mediaEvents.change(); h.flush();
  assert.equal(h.main.inert, false); assert.equal(h.ids.side.inert, false); assert.equal(h.ids.navBackdrop.hidden, true);
  assert.equal(h.ids.side.attrs["role"], undefined);
});
test("vehicle modal traps focus, blocks background and restores its Details button on close", () => {
  const h = setup(); h.listeners.click({ target: h.details }); h.ids.modal.classList.add("open");
  const title = new h.Element("h2"); h.ids.mtext.append(title); h.refresh();
  assert.equal(h.main.inert, true); assert.equal(h.ids.side.inert, true); assert.equal(h.document.activeElement, h.ids.close);
  assert.equal(h.ids.modal.attrs["aria-labelledby"], "vehicleModalTitle"); assert.equal(h.ids.modal.attrs["aria-hidden"], "false");
  assert.equal(h.key("Tab").prevented, true); h.ids.close.events.click();
  assert.equal(h.ids.modal.attrs["aria-hidden"], "true"); assert.equal(h.document.activeElement, h.details); assert.equal(h.main.inert, false);
});
test("desktop dialog still blocks background; backdrop and Escape close only the dialog", () => {
  const h = setup({ mobile: false }); assert.equal(h.ids.side.inert, false);
  h.listeners.click({ target: h.details }); h.ids.modal.classList.add("open"); h.refresh();
  assert.equal(h.ids.side.inert, true); h.ids.modal.events.click({ target: h.ids.mtext }); assert.equal(h.ids.modal.classList.contains("open"), true);
  h.key("Escape"); assert.equal(h.ids.modal.classList.contains("open"), false); assert.equal(h.ids.side.inert, false);
});
test("compact source details retain status, sync time and warnings and preserve expanded state after refresh", () => {
  const h = setup(), panel = h.ids.overviewConnection;
  const paragraphs = ["Connection: Stored snapshots available", "Expenses last successful sync: test time", "Source exported: test time",
    "Other source timestamps and notes", "Confirmed paid: $5,500 · Unmatched: $0"];
  panel.append(...paragraphs.map(text => { const p = new h.Element("p"); p.textContent = text; return p; })); h.refresh();
  let details = panel.querySelector("details.source-details"); assert.equal(details.open, false);
  assert.equal(panel.children.filter(node => node.tagName === "P").length, 3); assert.equal(details.children.length, 3);
  details.open = true; details.events.toggle(); panel.replaceChildren(...paragraphs.map(text => { const p = new h.Element("p"); p.textContent = text; return p; })); h.refresh();
  details = panel.querySelector("details.source-details"); assert.equal(details.open, true);
});
test("scrollable wrappers gain accessible keyboard navigation and update when the viewport fits", () => {
  const h = setup(); assert.equal(h.scroller.attrs["tabindex"], "0"); assert.equal(h.scroller.attrs["role"], "region");
  assert.equal(h.scroller.classList.contains("is-scrollable"), true);
  h.scroller.clientWidth = 900; h.windowEvents.resize(); h.flush(); assert.equal(h.scroller.classList.contains("is-scrollable"), false);
});
