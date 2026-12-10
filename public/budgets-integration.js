/* Fictional test data only. Never contains the producer's synchronization key. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const money = cents => cents === null || cents === undefined ? "Data Pending" :
    new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
  const stamp = value => value ? new Date(value).toLocaleString() : "Not yet synchronized";
  let state = { phase: "loading", data: null }, busy = false;
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function optionList(id, values, allText) {
    const select = $(id), previous = select.value;
    select.replaceChildren();
    const all = el("option", allText); all.value = "All"; select.append(all);
    [...new Set(values)].sort().forEach(value => {
      const option = el("option", value); option.value = value; select.append(option);
    });
    select.value = values.includes(previous) ? previous : "All";
  }
  function controls() {
    if ($("budgetConnection")) return;
    const panel = el("div", undefined, "card pad"); panel.id = "budgetConnection";
    panel.style.marginBottom = "14px"; panel.setAttribute("aria-live", "polite");
    $("budgets").insertBefore(panel, $("budgets").children[1]);
    const filters = el("div", undefined, "filter"); filters.style.marginBottom = "14px";
    [ ["bsub", "Subteam", "All subteams"], ["bvehicle", "Vehicle", "All vehicles"],
      ["bperiod", "Budget period", "All periods"] ].forEach(([id, label, all]) => {
      const select = el("select", undefined, "select"); select.id = id;
      select.setAttribute("aria-label", label);
      const option = el("option", all); option.value = "All"; select.append(option); select.value = "All";
      select.addEventListener("change", window.renderConnectedBudgets); filters.append(select);
    });
    const refresh = el("button", "Refresh test data", "btn dark"); refresh.type = "button";
    refresh.id = "budgetRefresh"; refresh.onclick = load; filters.append(refresh);
    $("budgets").insertBefore(filters, $("bcards"));
    const summary = el("div", undefined, "grid4"); summary.id = "budgetSummary";
    summary.style.marginBottom = "14px"; $("budgets").insertBefore(summary, $("bcards"));
  }
  function status() {
    controls();
    const panel = $("budgetConnection");
    panel.replaceChildren(el("b", "FICTIONAL TEST DATA · Budgets + synchronized Expenses"));
    const labels = {
      loading: "Connecting…", connected: "Saved budget snapshot available",
      "awaiting-first-sync": "Waiting for the first successful budget synchronization",
      error: "Connection failed — showing the last fetched test snapshot, if available",
      unauthorized: "Sign-in required", forbidden: "This account is not on the approved reader list",
    };
    panel.append(el("p", "Connection: " + (labels[state.phase] || "Unavailable")));
    panel.append(el("p", "Budget last successful sync: " + stamp(state.data?.lastSuccessfulSync)));
    panel.append(el("p", "Budget source exported: " + stamp(state.data?.sourceUpdatedAt)));
    if (state.data?.expenseConnection) {
      panel.append(el("p", "Expenses last successful sync: " + stamp(state.data.expenseConnection.lastSuccessfulSync)));
      if (!state.data.expenseConnection.available) panel.append(el("p", "Expense data unavailable. Spending and remaining budget are Data Pending."));
    }
    panel.append(el("p", "Matches subteam, vehicle and inclusive budget dates. Totals describe the imported fictional records; they do not certify complete financial coverage."));
    if (state.phase === "unauthorized") {
      const link = el("a", "Sign in with ChatGPT", "btn");
      link.href = "/signin-with-chatgpt?return_to=" + encodeURIComponent("/#budgets");
      link.target = "_top"; panel.append(link);
    }
  }
  const period = row => row.startDate + " → " + row.endDate;
  const key = (parent, label, value) => {
    const node = el("div", undefined, "key"); node.append(el("span", label), el("b", value)); parent.append(node);
  };
  window.renderConnectedBudgets = () => {
    status();
    $("bcards").replaceChildren(); $("enc").replaceChildren(); $("budgetSummary").replaceChildren();
    if (!state.data?.allocations) {
      $("bcards").append(el("article", "Data Pending — no synchronized budget snapshot available.", "card pad"));
      $("enc").append(el("p", "Synchronized expense comparisons will appear after budgets are connected."));
      return;
    }
    const rows = state.data.allocations.filter(row =>
      ($("bsub").value === "All" || row.subteam === $("bsub").value) &&
      ($("bvehicle").value === "All" || row.vehicle === $("bvehicle").value) &&
      ($("bperiod").value === "All" || period(row) === $("bperiod").value));
    const sum = field => rows.reduce((n, row) => n + (row[field] || 0), 0);
    const hasExpenses = state.data.expenseConnection.available;
    const complete = hasExpenses && rows.every(row => row.complete);
    [ ["Allocated budget", money(sum("amountCents")), "Selected allocation periods"],
      ["Actual spending", complete ? money(sum("paidCents")) : "Data incomplete", "Only confirmed Paid records"],
      ["Encumbered", hasExpenses ? money(sum("encumberedCents")) : "Data Pending", "Approved commitments, not paid"],
      ["Remaining budget", complete ? money(sum("remainingCents")) : "Data Pending", "Allocation minus actual spending"] ]
      .forEach(([label, value, hint]) => {
        const card = el("article", undefined, "card kpi");
        card.append(el("div", label, "lab"), el("div", value, "val"), el("span", hint, "hint"));
        $("budgetSummary").append(card);
      });
    for (const row of rows) {
      const card = el("article", undefined, "card bc"), top = el("div", undefined, "bct");
      const heading = el("div"); heading.append(el("b", row.subteam), el("small", row.vehicle),
        el("small", period(row)), el("small", row.id));
      const overpaid = row.paidCents !== null && row.paidCents > row.amountCents;
      const overcommitted = row.paidCents !== null && row.paidCents + row.encumberedCents > row.amountCents;
      const label = overpaid ? "Overspent" : overcommitted ? "Overcommitted" : !row.complete ? "Data incomplete" :
        row.utilization !== null && row.utilization >= 0.8 ? "Watch" : "On track";
      top.append(heading, el("span", label, "tag " + (label === "On track" ? "paid" : "pending")));
      card.append(top, el("div", money(row.amountCents) + " allocated", "bm"));
      const track = el("div", undefined, "track");
      track.setAttribute("role", "progressbar"); track.setAttribute("aria-label", row.subteam + " " + row.vehicle + " confirmed paid utilization");
      track.setAttribute("aria-valuemin", "0"); track.setAttribute("aria-valuemax", "100");
      const percentage = row.utilization === null ? null : Math.round(row.utilization * 100);
      track.setAttribute("aria-valuetext", percentage === null ? (row.complete ? "Zero allocation; utilization not applicable" : "Data incomplete") : percentage + "%");
      if (percentage !== null) track.setAttribute("aria-valuenow", String(Math.min(100, Math.max(0, percentage))));
      const fill = el("div", undefined, "fill " + (overpaid ? "red" : label === "Watch" ? "amber" : "green"));
      fill.style.width = (percentage === null ? 0 : Math.min(100, Math.max(0, percentage))) + "%";
      track.append(fill); card.append(track);
      const keys = el("div", undefined, "keys"); keys.style.marginTop = "14px";
      key(keys, "Confirmed paid only", money(row.paidCents));
      key(keys, "Encumbered", money(row.encumberedCents));
      key(keys, "Status not provided", money(row.unclassifiedCents));
      key(keys, "Remaining (allocation − actual)", money(row.remainingCents));
      key(keys, "After actual + encumbrances", money(row.availableAfterCommitmentsCents));
      key(keys, "Utilization", percentage === null ? (row.complete ? "N/A" : "Data Pending") : percentage + "%");
      key(keys, "Matched records", row.transactionCount === null ? "Data Pending" : String(row.transactionCount));
      card.append(keys); $("bcards").append(card);
      key($("enc"), row.subteam + " · " + row.vehicle,
        "Paid " + money(row.paidCents) + " · Encumbered " + money(row.encumberedCents));
    }
    if (!rows.length) $("bcards").append(el("article", "No budget allocations match these filters.", "card pad"));
    $("budgetConnection").append(el("p", rows.length + " selected allocations · " + money(sum("amountCents")) + " allocated."));
    if (hasExpenses) {
      $("budgetConnection").append(el("p", "Selected allocations: " + money(sum("unclassifiedCents")) +
        " has no financial status. These amounts are not treated as paid or encumbered."));
      $("budgetConnection").append(el("p", "Across all allocations: " + state.data.unmatchedCount +
        " expense records (" + money(state.data.unmatchedCents) + ") have no matching budget scope or period; they are not assigned elsewhere."));
    }
  };
  async function load() {
    if (busy) return; busy = true;
    try {
      const response = await fetch("/api/budgets", { credentials: "same-origin", cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        state = { phase: response.status === 401 ? "unauthorized" : "forbidden", data: null };
      } else {
        if (!response.ok) throw Error("Unavailable");
        const data = await response.json();
        if (data.dataMode !== "fictional-test" || !Array.isArray(data.budgets) ||
            (data.status !== "awaiting-first-sync" && !Array.isArray(data.allocations))) throw Error("Invalid response");
        state = { phase: data.status, data };
        optionList("bsub", data.budgets.map(row => row.subteam), "All subteams");
        optionList("bvehicle", data.budgets.map(row => row.vehicle), "All vehicles");
        optionList("bperiod", data.budgets.map(period), "All periods");
      }
    } catch { state.phase = "error"; }
    finally { busy = false; window.renderConnectedBudgets(); }
  }
  document.addEventListener("DOMContentLoaded", () => {
    controls();
    document.querySelector('[data-p="budgets"]').addEventListener("click", load);
    document.querySelectorAll('[data-go="budgets"]').forEach(node => node.addEventListener("click", load));
    $("refresh").addEventListener("click", () => { if ($("budgets").classList.contains("active")) load(); });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && $("budgets").classList.contains("active")) load();
    });
    setInterval(() => { if (!document.hidden && $("budgets").classList.contains("active")) load(); }, 60000);
    if (location.hash === "#budgets") document.querySelector('[data-p="budgets"]').click();
    else if ($("budgets").classList.contains("active")) load();
  });
})();
