/* Presentation and accessible navigation only; no financial requests or storage. */
(() => {
  "use strict";
  document.addEventListener("DOMContentLoaded", () => {
    const $ = id => document.getElementById(id);
    const side = $("side"), menu = $("menu"), backdrop = $("navBackdrop"), modal = $("modal");
    const main = document.querySelector(".main"), mobile = window.matchMedia("(max-width: 760px)");
    const close = $("close"), sideClose = $("sideClose");
    let navOpen = false, modalWasOpen = false, locked = false, savedY = 0, savedStyles = null, opener = null;
    let queued = false;
    const detailState = new Map(), observedScrollers = new WeakSet();
    const hasModal = () => modal.classList.contains("open");
    const focusable = parent => [...parent.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
      .filter(node => !node.closest("[hidden]") && !node.inert);
    function scrollLock(needed) {
      if (needed === locked) return;
      locked = needed;
      if (needed) {
        savedY = window.scrollY;
        savedStyles = { position: document.body.style.position, top: document.body.style.top,
          width: document.body.style.width, left: document.body.style.left, right: document.body.style.right };
        Object.assign(document.body.style, { position: "fixed", top: -savedY + "px", width: "100%", left: "0", right: "0" });
        document.body.classList.add("ui-scroll-lock");
      } else {
        Object.assign(document.body.style, savedStyles || {});
        document.body.classList.remove("ui-scroll-lock");
        window.scrollTo({ top: savedY, left: 0, behavior: "instant" });
      }
    }
    function syncInert() {
      const dialog = hasModal();
      main.inert = dialog || mobile.matches && navOpen;
      side.inert = dialog || mobile.matches && !navOpen;
      side.setAttribute("aria-hidden", String(side.inert));
      scrollLock(dialog || mobile.matches && navOpen);
    }
    function setNavigation(open, { restore = true, resetScroll = false } = {}) {
      navOpen = Boolean(open && mobile.matches);
      side.classList.toggle("open", navOpen);
      backdrop.hidden = !navOpen;
      menu.setAttribute("aria-expanded", String(navOpen));
      menu.setAttribute("aria-label", navOpen ? "Close navigation" : "Open navigation");
      if (navOpen) { side.setAttribute("role", "dialog"); side.setAttribute("aria-modal", "true"); }
      else { side.removeAttribute("role"); side.removeAttribute("aria-modal"); }
      if (resetScroll && locked) savedY = 0;
      syncInert();
      if (navOpen) sideClose.focus({ preventScroll: true });
      else if (restore && mobile.matches && !hasModal()) menu.focus({ preventScroll: true });
    }
    function closeModal() {
      modal.classList.remove("open"); syncDialog();
    }
    function syncDialog() {
      const open = hasModal();
      modal.setAttribute("aria-hidden", String(!open));
      if (open && navOpen) setNavigation(false, { restore: false });
      const title = $("mtext").querySelector("h2");
      if (title) { title.id = "vehicleModalTitle"; modal.setAttribute("aria-labelledby", title.id); }
      else modal.removeAttribute("aria-labelledby");
      if (open && !modalWasOpen) {
        if (!opener || !opener.isConnected) opener = document.activeElement;
        close.focus({ preventScroll: true });
      }
      const didClose = modalWasOpen && !open;
      modalWasOpen = open;
      syncInert();
      if (didClose && opener?.isConnected) opener.focus({ preventScroll: true });
    }
    // Replace the original uncoordinated toggles; keep page and finance handlers.
    menu.onclick = null; close.onclick = null; modal.onclick = null;
    menu.addEventListener("click", () => setNavigation(!navOpen));
    sideClose.addEventListener("click", () => setNavigation(false));
    backdrop.addEventListener("click", () => setNavigation(false));
    document.querySelectorAll(".nav button").forEach(button => button.addEventListener("click", () => {
      setNavigation(false, { restore: false, resetScroll: true });
      if (mobile.matches) {
        const heading = document.querySelector(".page.active h1");
        if (heading) { heading.setAttribute("tabindex", "-1"); heading.focus({ preventScroll: true }); }
      }
    }));
    close.addEventListener("click", closeModal);
    modal.addEventListener("click", event => { if (event.target === modal) closeModal(); });
    document.addEventListener("click", event => {
      const card = event.target.closest(".vehicle");
      if (card && !event.target.closest("a")) opener = event.target.closest("button") || card.querySelector(".vehicle-details") || card;
    }, true);
    document.addEventListener("keydown", event => {
      const dialog = hasModal() ? modal : navOpen ? side : null;
      if (!dialog) return;
      if (event.key === "Escape") { event.preventDefault(); if (hasModal()) closeModal(); else setNavigation(false); return; }
      if (event.key !== "Tab") return;
      const nodes = focusable(dialog), first = nodes[0], last = nodes[nodes.length - 1];
      if (!first) { event.preventDefault(); return; }
      if (!dialog.contains(document.activeElement) || event.shiftKey && document.activeElement === first) {
        event.preventDefault(); (event.shiftKey ? last : first).focus();
      } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    function compactSources() {
      for (const id of ["expenseConnection", "budgetConnection", "sponsorshipConnection", "overviewConnection", "vehiclesConnection", "dataConnection"]) {
        const panel = $(id); if (!panel) continue;
        const paragraphs = [...panel.children].filter(node => node.tagName === "P");
        const extra = paragraphs.filter((node, i) => i > 1 &&
          !/unavailable|incomplete|unmatched|has no financial status|confirmed paid:|matching records|selected allocations|not distributed|not prorated/i.test(node.textContent));
        if (!extra.length) continue;
        let details = panel.querySelector("details.source-details");
        if (!details) {
          details = document.createElement("details"); details.className = "source-details";
          const summary = document.createElement("summary"); summary.textContent = "Data sources & notes"; details.append(summary);
          details.open = detailState.has(id) ? detailState.get(id) : !mobile.matches;
          details.addEventListener("toggle", () => detailState.set(id, details.open)); panel.append(details);
        }
        extra.forEach(node => details.append(node));
      }
    }
    function updateScroller(wrap) {
      if (!wrap.clientWidth) return;
      const overflows = wrap.scrollWidth > wrap.clientWidth + 1;
      if (wrap.classList.contains("is-scrollable") !== overflows) wrap.classList.toggle("is-scrollable", overflows);
    }
    const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(entries => entries.forEach(entry => updateScroller(entry.target))) : null;
    function enhance() {
      queued = false; syncDialog(); compactSources();
      document.querySelectorAll(".tw").forEach(wrap => {
        if (!observedScrollers.has(wrap)) {
          observedScrollers.add(wrap); wrap.setAttribute("tabindex", "0"); wrap.setAttribute("role", "region");
          const title = wrap.closest("article")?.querySelector("h3")?.textContent;
          wrap.setAttribute("aria-label", (title || "Financial records") + " — horizontally scrollable");
          resizeObserver?.observe(wrap);
        }
        updateScroller(wrap);
      });
    }
    function schedule() { if (!queued) { queued = true; requestAnimationFrame(enhance); } }
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    mobile.addEventListener("change", () => {
      setNavigation(false, { restore: false });
      document.querySelectorAll("details.source-details").forEach(details => { details.open = !mobile.matches; });
      schedule();
    });
    window.addEventListener("resize", schedule);
    setNavigation(false, { restore: false }); enhance();
  });
})();
