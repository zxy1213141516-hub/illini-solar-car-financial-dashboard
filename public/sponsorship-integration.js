/* Fictional sponsorship records only. Producer credentials never reach this file. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const money = cents => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
  const stamp = value => value ? new Date(value).toLocaleString() : "Not yet synchronized";
  let state = { phase: "loading", data: null }, busy = false;
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function options(id, values, label) {
    const select = $(id), previous = select.value;
    select.replaceChildren();
    const all = el("option", label); all.value = ""; select.append(all);
    [...new Set(values)].sort().forEach(value => {
      const option = el("option", value); option.value = value; select.append(option);
    });
    select.value = values.includes(previous) ? previous : "";
  }
  function controls() {
    if ($("sponsorshipConnection")) return;
    const panel = el("div", undefined, "card pad"); panel.id = "sponsorshipConnection";
    panel.style.marginBottom = "14px"; panel.setAttribute("aria-live", "polite");
    $("sponsorship").insertBefore(panel, $("sponsorship").children[1]);
    const filters = el("div", undefined, "filter"); filters.style.marginBottom = "14px";
    const search = el("input", undefined, "search"); search.id = "sponsorSearch";
    search.placeholder = "Search sponsorships"; search.setAttribute("aria-label", "Search fictional sponsorship records");
    search.addEventListener("input", window.renderConnectedSponsorship); filters.append(search);
    [["sponsorFilter", "Sponsor", "All sponsors"], ["sponsorType", "Contribution type", "All types"],
      ["sponsorStatus", "Contribution status", "All statuses"]].forEach(([id, label, all]) => {
      const select = el("select", undefined, "select"); select.id = id; select.setAttribute("aria-label", label);
      const option = el("option", all); option.value = ""; select.append(option); select.value = "";
      select.addEventListener("change", window.renderConnectedSponsorship); filters.append(select);
    });
    const sort = el("select", undefined, "select"); sort.id = "sponsorSort";
    sort.setAttribute("aria-label", "Sort sponsorship records");
    [["date", "Newest activity"], ["amount-desc", "Amount: high to low"], ["amount-asc", "Amount: low to high"],
      ["sponsor", "Sponsor: A to Z"]].forEach(([value, text]) => {
        const option = el("option", text); option.value = value; sort.append(option);
      });
    sort.value = "date"; sort.addEventListener("change", window.renderConnectedSponsorship); filters.append(sort);
    $("sponsorship").insertBefore(filters, $("sstats"));
    const refresh = $("sponsorship").querySelector(".head button");
    refresh.textContent = "Refresh test data"; refresh.type = "button"; refresh.onclick = load;
  }
  const groups = [
    ["receivedCashCents", "Cash received", "Received cash contributions only", "received"],
    ["pendingCashCents", "Cash pending", "Commitments; not received funds", "pending"],
    ["receivedInKindCents", "In-kind received", "Estimated value; not cash", "received"],
    ["pendingInKindCents", "In-kind pending", "Estimated value; not received", "pending"],
  ];
  function totals(rows) {
    const value = Object.fromEntries(groups.map(group => [group[0], 0]));
    for (const row of rows) value[(row.status === "Received" ? "received" : "pending") +
      (row.type === "Cash" ? "CashCents" : "InKindCents")] += row.amountCents;
    return value;
  }
  function status() {
    controls();
    const panel = $("sponsorshipConnection");
    panel.replaceChildren(el("b", "FICTIONAL TEST DATA · Sponsorship"));
    const labels = {
      loading: "Connecting…", connected: "Saved sponsorship snapshot available",
      "awaiting-first-sync": "Waiting for the first successful sponsorship synchronization",
      error: "Connection failed — showing the last fetched test snapshot, if available",
      unauthorized: "Sign-in required", forbidden: "This account is not on the approved reader list",
    };
    panel.append(el("p", "Connection: " + (labels[state.phase] || "Unavailable")));
    panel.append(el("p", "Last successful sync: " + stamp(state.data?.lastSuccessfulSync)));
    panel.append(el("p", "Source exported: " + stamp(state.data?.sourceUpdatedAt)));
    panel.append(el("p", "Pending commitments never count as received cash. In-kind amounts are estimated values, not cash."));
    if (state.phase === "unauthorized") {
      const link = el("a", "Sign in with ChatGPT", "btn");
      link.href = "/signin-with-chatgpt?return_to=" + encodeURIComponent("/#sponsorship"); link.target = "_top";
      panel.append(link);
    }
  }
  function monthly(rows) {
    const months = new Map();
    for (const row of rows.filter(row => row.status === "Received")) {
      const key = row.receivedDate.slice(0, 7);
      if (!months.has(key)) months.set(key, { cash: 0, inkind: 0 });
      months.get(key)[row.type === "Cash" ? "cash" : "inkind"] += row.amountCents;
    }
    const chart = $("sponsorMonths"); chart.replaceChildren();
    if (!months.size) {
      chart.append(el("p", "No received contributions match these filters. Pending items do not appear in this chart."));
      chart.style.minWidth = "0"; return;
    }
    const max = Math.max(1, ...[...months.values()].flatMap(value => [value.cash, value.inkind]));
    chart.style.minWidth = Math.max(240, months.size * 85) + "px";
    for (const [month, values] of [...months].sort((a, b) => a[0].localeCompare(b[0]))) {
      const group = el("div", undefined, "bg");
      const label = month + ": cash received " + money(values.cash) + "; in-kind received estimate " + money(values.inkind);
      group.setAttribute("role", "img"); group.setAttribute("aria-label", label); group.title = label;
      [[values.cash, "income"], [values.inkind, "expense"]].forEach(([amount, color]) => {
        const bar = el("div", undefined, "bar " + color); bar.style.height = (amount / max * 100) + "%";
        bar.style.minHeight = "0"; group.append(bar);
      });
      group.append(el("span", month, "bgl")); chart.append(group);
    }
  }
  window.renderConnectedSponsorship = () => {
    status();
    $("sstats").replaceChildren(); $("srows").replaceChildren(); $("sponsorFunding").replaceChildren(); $("sponsorMonths").replaceChildren();
    if (!state.data?.lastSuccessfulSync) {
      $("sstats").append(el("article", "Data Pending — no synchronized sponsorship snapshot available.", "card pad"));
      const tr = el("tr"), td = el("td", "No synchronized test data available. Original demo sponsors are not used as a fallback.");
      td.colSpan = 8; tr.append(td); $("srows").append(tr); return;
    }
    const query = $("sponsorSearch").value.toLowerCase();
    const rows = state.data.sponsorships.filter(row =>
      (!$("sponsorFilter").value || row.sponsor === $("sponsorFilter").value) &&
      (!$("sponsorType").value || row.type === $("sponsorType").value) &&
      (!$("sponsorStatus").value || row.status === $("sponsorStatus").value) &&
      [row.id, row.sponsor, row.description].join(" ").toLowerCase().includes(query));
    const sort = $("sponsorSort").value;
    rows.sort((a, b) => sort === "amount-desc" ? b.amountCents - a.amountCents : sort === "amount-asc" ? a.amountCents - b.amountCents :
      sort === "sponsor" ? a.sponsor.localeCompare(b.sponsor) :
        (b.receivedDate || b.commitmentDate).localeCompare(a.receivedDate || a.commitmentDate) || a.id.localeCompare(b.id));
    const summary = totals(rows);
    for (const [field, label, hint, tag] of groups) {
      const card = el("article", undefined, "card stat"); card.style.minWidth = "0";
      card.append(el("small", label), el("b", money(summary[field])), el("span", hint, "tag " + tag)); $("sstats").append(card);
      const key = el("div", undefined, "key"); key.append(el("span", label), el("b", money(summary[field]))); $("sponsorFunding").append(key);
    }
    for (const row of rows) {
      const tr = el("tr");
      [row.id, row.sponsor, row.type, row.status, money(row.amountCents), row.commitmentDate,
        row.receivedDate || "Not received", row.description || "—"].forEach((value, index) => {
          const td = el("td", undefined, index === 4 ? "right" : undefined);
          if (index === 3) td.append(el("span", value, "tag " + row.status.toLowerCase())); else td.textContent = value;
          tr.append(td);
        });
      $("srows").append(tr);
    }
    if (!rows.length) {
      const tr = el("tr"), td = el("td", "No sponsorship records match these filters."); td.colSpan = 8; tr.append(td); $("srows").append(tr);
    }
    monthly(rows);
    $("sponsorshipConnection").append(el("p", rows.length + " matching contribution records. Cards, register and chart use the same filtered records."));
  };
  async function load() {
    if (busy) return; busy = true;
    try {
      const response = await fetch("/api/sponsorship", { credentials: "same-origin", cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        state = { phase: response.status === 401 ? "unauthorized" : "forbidden", data: null };
        options("sponsorFilter", [], "All sponsors"); options("sponsorType", [], "All types"); options("sponsorStatus", [], "All statuses");
        $("sponsorSearch").value = "";
      }
      else {
        if (!response.ok) throw Error("Unavailable");
        const data = await response.json();
        if (data.dataMode !== "fictional-test" || !Array.isArray(data.sponsorships)) throw Error("Invalid response");
        state = { phase: data.status, data };
        options("sponsorFilter", data.sponsorships.map(row => row.sponsor), "All sponsors");
        options("sponsorType", data.sponsorships.map(row => row.type), "All types");
        options("sponsorStatus", data.sponsorships.map(row => row.status), "All statuses");
      }
    } catch { state.phase = "error"; }
    finally { busy = false; window.renderConnectedSponsorship(); }
  }
  document.addEventListener("DOMContentLoaded", () => {
    controls(); document.querySelector('[data-p="sponsorship"]').addEventListener("click", load);
    $("refresh").addEventListener("click", () => { if ($("sponsorship").classList.contains("active")) load(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden && $("sponsorship").classList.contains("active")) load(); });
    setInterval(() => { if (!document.hidden && $("sponsorship").classList.contains("active")) load(); }, 60000);
    if (location.hash === "#sponsorship") document.querySelector('[data-p="sponsorship"]').click();
    else if ($("sponsorship").classList.contains("active")) load();
  });
})();
