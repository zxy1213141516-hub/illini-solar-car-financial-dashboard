/* Phase 1: only this page reads the synchronized dataset. No secrets here. */
(() => {
  "use strict";
  let state = { phase: "loading", rows: null, lastSuccessfulSync: null, sourceUpdatedAt: null };
  let busy = false;
  const $ = id => document.getElementById(id);
  const money = cents => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  const dateTime = value => value ? new Date(value).toLocaleString() : "Not yet synchronized";
  function controls() {
    if ($("expenseConnection")) return;
    const panel = element("div", undefined, "card pad");
    panel.id = "expenseConnection";
    panel.style.marginBottom = "14px";
    panel.setAttribute("aria-live", "polite");
    $("expenses").insertBefore(panel, $("expenses").children[1]);
    // Existing export button was a placeholder. Do not imply it exports live data.
    const oldExport = $("expenses").querySelector(".head button");
    oldExport.textContent = "Refresh test data";
    oldExport.onclick = load;
    oldExport.type = "button";
    $("search").setAttribute("aria-label", "Search synchronized test expenses");
    ["esub", "eveh", "estat"].forEach((id, i) =>
      $(id).setAttribute("aria-label", ["Subteam", "Vehicle", "Financial status"][i]));
  }
  function options(id, values, label) {
    const selected = $(id).value;
    $(id).replaceChildren();
    const all = element("option", label); all.value = "All"; $(id).append(all);
    [...new Set(values)].sort().forEach(value => {
      const option = element("option", value); option.value = value; $(id).append(option);
    });
    $(id).value = values.includes(selected) ? selected : "All";
  }
  function status() {
    controls();
    const panel = $("expenseConnection");
    panel.replaceChildren(element("b", "FICTIONAL TEST DATA · Expenses only"));
    const labels = {
      loading: "Connecting…",
      connected: "Connected",
      stale: "Stale — source or sync is over 30 minutes old",
      error: "Connection failed — showing only the last fetched test snapshot, if available",
      "awaiting-first-sync": "Waiting for the first successful synchronization",
      unauthorized: "Sign-in required",
      forbidden: "Signed-in account is not on the approved reader list",
    };
    panel.append(element("p", "Connection: " + (labels[state.phase] || "Unavailable")));
    panel.append(element("p", "Last successful sync: " + dateTime(state.lastSuccessfulSync)));
    panel.append(element("p", "Source exported: " + dateTime(state.sourceUpdatedAt)));
    panel.append(element("p", "Status not provided is not assumed to mean Paid."));
    if (state.phase === "unauthorized") {
      const anchor = element("a", "Sign in with ChatGPT", "btn");
      anchor.href = "/signin-with-chatgpt?return_to=" + encodeURIComponent("/#expenses");
      anchor.target = "_top";
      panel.append(anchor);
    }
  }
  window.renderConnectedExpenses = () => {
    status();
    const tbody = $("erows"); tbody.replaceChildren();
    if (!state.rows) {
      const tr = element("tr"), cell = element("td", "No synchronized test data available. The old demo transactions are not used as a fallback.");
      cell.colSpan = 8; tr.append(cell); tbody.append(tr); return;
    }
    const query = $("search").value.toLowerCase();
    const rows = state.rows.filter(row =>
      ($("esub").value === "All" || row.subteam === $("esub").value) &&
      ($("eveh").value === "All" || row.vehicle === $("eveh").value) &&
      ($("estat").value === "All" || row.status === $("estat").value) &&
      [row.id, row.description, row.category, row.subteam, row.vehicle].join(" ").toLowerCase().includes(query));
    for (const row of rows) {
      const tr = element("tr");
      [row.id, row.date, row.description, row.subteam, row.vehicle, row.category, row.status, money(row.amountCents)]
        .forEach((value, i) => {
          const td = element("td", undefined, i === 7 ? "right" : undefined);
          if (i === 6) td.append(element("span", value, "tag " + (value === "Paid" ? "paid" : value === "Encumbered" ? "encumbered" : "demo")));
          else td.textContent = value;
          tr.append(td);
        });
      tbody.append(tr);
    }
    if (!rows.length) {
      const tr = element("tr"), td = element("td", "No synchronized test records match these filters.");
      td.colSpan = 8; tr.append(td); tbody.append(tr);
    }
    $("expenseConnection").append(element("p", rows.length + " matching records · " +
      money(rows.reduce((total, row) => total + row.amountCents, 0)) +
      " recorded amount (not a confirmed paid-expense total)."));
  };
  async function load() {
    if (busy) return; busy = true;
    try {
      const response = await fetch("/api/expenses", { credentials: "same-origin", cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        state = { phase: response.status === 401 ? "unauthorized" : "forbidden", rows: null };
      } else {
        if (!response.ok) throw new Error("Connection unavailable");
        const data = await response.json();
        if (data.dataMode !== "fictional-test" || !Array.isArray(data.expenses)) throw new Error("Invalid response");
        state = {
          phase: data.status, rows: data.expenses,
          lastSuccessfulSync: data.lastSuccessfulSync, sourceUpdatedAt: data.sourceUpdatedAt,
        };
        options("esub", state.rows.map(row => row.subteam), "All subteams");
        options("eveh", state.rows.map(row => row.vehicle), "All vehicles");
        options("estat", state.rows.map(row => row.status), "All statuses");
      }
    } catch { state.phase = "error"; }
    finally { busy = false; window.renderConnectedExpenses(); }
  }
  document.addEventListener("DOMContentLoaded", () => {
    if (location.hash === "#expenses") document.querySelector('[data-p="expenses"]').click();
    $("refresh").addEventListener("click", load);
    document.querySelector('[data-p="expenses"]').addEventListener("click", load);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && $("expenses").classList.contains("active")) load();
    });
    setInterval(() => {
      if (!document.hidden && $("expenses").classList.contains("active")) load();
    }, 60000);
    load();
  });
})();
