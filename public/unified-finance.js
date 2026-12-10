import * as Finance from "./finance-model.mjs";

// No credentials or financial fallback fixtures. Only authenticated snapshots.
const $ = id => document.getElementById(id);
const money = value => value === null || value === undefined ? "Data Pending" :
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value / 100);
const percentage = value => value === null ? "Data Pending" : Math.round(value * 100) + "%";
const stamp = value => value ? new Date(value).toLocaleString() : "Not yet synchronized";
let state = { phase: "loading", data: null }, busy = false, openedVehicle = null, compared = false;
const vehicleList = () => window.illiniVehicles || [];
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function key(parent, label, value) {
  const row = el("div", undefined, "key"); row.append(el("span", label), el("b", value)); parent.append(row);
}
function card(label, value, hint) {
  const node = el("article", undefined, "card kpi"); node.style.minWidth = "0"; node.style.overflowWrap = "anywhere";
  node.append(el("div", label, "lab"), el("div", value, "val"), el("span", hint, "hint")); return node;
}
function table(parent, headers, rows) {
  const wrap = el("div", undefined, "tw"), table = el("table", undefined, "table"), head = el("thead"), tr = el("tr"), body = el("tbody");
  headers.forEach(text => tr.append(el("th", text))); head.append(tr);
  for (const values of rows) { const row = el("tr"); values.forEach(value => row.append(el("td", value))); body.append(row); }
  table.append(head, body); wrap.append(table); parent.append(wrap);
}
function chart(parent, rows, series) {
  parent.replaceChildren();
  if (!rows.length) { parent.append(el("p", "Data Pending — no recorded months in this view.")); return; }
  const max = Math.max(1, ...rows.flatMap(row => series.map(([field]) => row[field] || 0)));
  parent.style.minWidth = Math.max(240, rows.length * 76) + "px";
  for (const row of rows) {
    const group = el("div", undefined, "bg");
    const label = row.month + ": " + series.map(([field, title]) => title + " " + money(row[field])).join("; ");
    group.title = label; group.setAttribute("role", "img"); group.setAttribute("aria-label", label);
    series.forEach(([field], i) => {
      const bar = el("div", undefined, "bar " + (i ? "expense" : "income"));
      bar.style.minHeight = "0"; bar.style.height = ((row[field] || 0) / max * 100) + "%"; group.append(bar);
    });
    group.append(el("span", row.month, "bgl")); parent.append(group);
  }
}
function options(id, values, label) {
  const select = $(id), old = select.value;
  select.replaceChildren(); const all = el("option", label); all.value = "All"; select.append(all);
  [...new Set(values)].sort().forEach(value => { const option = el("option", value); option.value = value; select.append(option); });
  select.value = values.includes(old) ? old : "All";
}
function panel(page, id) {
  if ($(id)) return $(id);
  const node = el("div", undefined, "card pad"); node.id = id; node.style.marginBottom = "14px";
  node.setAttribute("aria-live", "polite"); $(page).insertBefore(node, $(page).children[1]); return node;
}
function connection(page, id) {
  const node = panel(page, id); node.replaceChildren(el("b", "FICTIONAL TEST DATA · Synchronized financial sources"));
  const labels = { loading: "Connecting…", connected: "Stored snapshots available", partial: "Some sources have not synchronized yet",
    error: "Refresh failed — showing the last fetched snapshots, if available", unauthorized: "Sign-in required",
    forbidden: "This account is not on the approved reader list" };
  node.append(el("p", "Connection: " + (labels[state.phase] || "Unavailable")));
  for (const [name, source] of Object.entries(state.data?.sources || {})) {
    node.append(el("p", name + " · last successful sync: " + stamp(source.lastSuccessfulSync) + " · source exported: " + stamp(source.sourceUpdatedAt)));
  }
  node.append(el("p", "Each sheet exports independently. These are partial fictional records, not certified historical costs or a bank balance."));
  if (state.phase === "unauthorized") {
    const link = el("a", "Sign in with ChatGPT", "btn"); link.href = "/signin-with-chatgpt?return_to=" + encodeURIComponent("/#" + page);
    link.target = "_top"; node.append(link);
  }
  return node;
}
const filters = () => ({ subteam: $("osub").value, vehicle: $("oveh").value, year: $("oyear").value });
function overview() {
  const status = connection("overview", "overviewConnection");
  for (const id of ["kpis", "cats", "health", "recent", "overviewFunding", "months"]) $(id).replaceChildren();
  $("dtotal").replaceChildren(); $("overviewDonut").style.background = "var(--l)";
  if (!state.data) { $("kpis").append(card("Synchronized finances", "Data Pending", "No demonstration fallback")); return; }
  const model = Finance.overview(state.data, filters());
  [["Total budget", money(model.budget.amountCents), "Selected allocation periods"],
    ["Actual spending", money(model.spend.actualCents), "Confirmed Paid only; unknown status makes total incomplete"],
    ["Remaining budget", money(model.budget.remainingCents), "Allocation − actual; requires matched budget scopes"],
    ["Budget utilization", percentage(model.budget.utilization), "Encumbrances are shown separately"]]
    .forEach(values => $("kpis").append(card(...values)));
  status.append(el("p", "Confirmed paid: " + money(model.spend.confirmedPaidCents) + " · Encumbered: " + money(model.spend.encumberedCents) +
    " · Status not provided: " + money(model.spend.unknownCents) + " · Unmatched to a budget: " + money(model.budget.unmatched.recordedCents)));
  if (model.budget.crossesYear) status.append(el("p", "A selected allocation spans more than one year. Choose All years to use its full budget; annual amounts are not prorated."));
  $("incomeScope").textContent = model.incomeIsOrganizationWide
    ? "Received cash is not attributed to subteams or vehicles. Income bars are Data Pending in this scoped view."
    : "Received Cash by received date vs. Paid expenses by transaction date. Pending and in-kind are excluded.";
  chart($("months"), model.monthly, [["incomeCents", "Received cash"], ["actualCents", "Paid expenses"]]);
  const colors = ["#ff6b26", "#314d75", "#7d93b3", "#a1b8c6", "#d5dde9"];
  const positive = (model.categories || []).filter(row => row.confirmedPaidCents > 0);
  let position = 0;
  if (model.spend.confirmedPaidCents > 0) {
    const stops = positive.map((row, i) => { const start = position; position += row.confirmedPaidCents / model.spend.confirmedPaidCents * 100;
      return colors[i % colors.length] + " " + start + "% " + position + "%"; });
    $("overviewDonut").style.background = "conic-gradient(" + stops.join(",") + ")";
  }
  $("dtotal").append(el("span", money(model.spend.confirmedPaidCents)), el("small", model.spend.complete ? "confirmed paid" : "known paid · partial"));
  for (const [i, row] of (model.categories || []).entries()) {
    const line = el("div", undefined, "key"), label = el("span"), dot = el("i", undefined, "d"); dot.style.background = colors[i % colors.length];
    label.append(dot, el("span", row.name)); line.append(label, el("b", money(row.confirmedPaidCents))); $("cats").append(line);
  }
  if (!model.categories?.length) $("cats").append(el("p", "No category records available in this view."));
  for (const row of model.subteams) {
    const line = el("div", undefined, "keys"); key(line, row.name, percentage(row.budget.utilization));
    key(line, "Budget / confirmed paid", money(row.budget.amountCents) + " / " + money(row.spend.confirmedPaidCents));
    const track = el("div", undefined, "track"), fill = el("div", undefined, "fill " + (row.budget.utilization > 1 ? "red" : "green"));
    fill.style.width = Math.min(100, Math.max(0, (row.budget.utilization || 0) * 100)) + "%"; track.append(fill); line.append(track); $("health").append(line);
  }
  for (const row of model.recent || []) {
    const tr = el("tr"); [row.date, row.description, row.subteam, row.vehicle, row.status, money(row.amountCents)].forEach(value => tr.append(el("td", value))); $("recent").append(tr);
  }
  if (!model.recent?.length) { const tr = el("tr"), td = el("td", model.recent === null ? "Data Pending" : "No transactions in this view."); td.colSpan = 6; tr.append(td); $("recent").append(tr); }
  for (const [field, title] of [["receivedCashCents", "Cash received"], ["pendingCashCents", "Cash pending"],
    ["receivedInKindCents", "In-kind received estimate"], ["pendingInKindCents", "In-kind pending estimate"]]) {
    $("overviewFunding").append(card(title, money(model.funding?.[field]), "Organization-wide · selected year"));
  }
}
function vehicleCards() {
  const status = connection("vehicles", "vehiclesConnection");
  for (const entry of vehicleList()) {
    const parent = document.querySelector('.vehicle[data-v="' + entry[0] + '"] .vb');
    if (!parent) continue;
    let node = $("financial-" + entry[0]);
    if (!node) { node = el("div", undefined, "pendingbox"); node.id = "financial-" + entry[0]; parent.append(node); }
    node.replaceChildren(el("b", "FICTIONAL TEST FINANCES"));
    const model = state.data ? Finance.vehicle(state.data, entry[1], $("vyear").value) : null;
    key(node, "Recorded actual cost", money(model?.actualCents)); key(node, "Budget allocation", money(model?.budget.amountCents));
    key(node, "Encumbered", money(model?.hasRecords ? model.spend.encumberedCents : null));
    node.append(el("p", model?.historicalCoverage || "Data Pending"));
  }
  if (state.data) {
    const rows = state.data.expenses?.filter(row => !Finance.VEHICLE_NAMES.some(name => name.toLowerCase() === row.vehicle.toLowerCase()) &&
      ($("vyear").value === "All" || row.date.startsWith($("vyear").value))) ?? null;
    const spend = Finance.spending(rows);
    status.append(el("p", "Shared / Unassigned or other vehicle labels: " + (spend.count ?? "Data Pending") + " records · " +
      money(spend.confirmedPaidCents) + " confirmed paid. These records are not distributed among the four cars."));
  }
}
function vehicleDetail() {
  const entry = vehicleList().find(row => row[0] === openedVehicle);
  if (!entry) return;
  $("mimg").src = entry[6]; $("mimg").alt = entry[1] + " official Illini Solar Car photograph";
  const body = $("mtext"); body.replaceChildren(el("span", "GEN " + entry[2] + " · FICTIONAL TEST FINANCES", "tag demo"),
    el("h2", entry[1]), el("p", entry[3] + " · " + entry[4]), el("p", entry[5]));
  const source = el("a", "Official vehicle source ↗", "btn"); source.href = entry[7]; source.target = "_blank"; source.rel = "noopener noreferrer"; body.append(source);
  if (!state.data) { body.append(el("div", "Data Pending — sign in or refresh the synchronized sources.", "pendingbox")); return; }
  const model = Finance.vehicle(state.data, entry[1], $("vyear").value), summary = el("div", undefined, "grid4"); summary.style.marginTop = "18px";
  summary.append(card("Recorded actual cost", money(model.actualCents), "Paid records; not a certified lifetime development cost"),
    card("Budget allocation", money(model.budget.amountCents), "Only explicit vehicle allocations"),
    card("Encumbered", money(model.hasRecords ? model.spend.encumberedCents : null), "Approved, not yet paid"),
    card("Data completeness", model.historicalCoverage, model.spend.unknownCount ? "Some financial statuses are missing" : "Historical coverage is unverified"));
  body.append(summary, el("p", "Year: " + $("vyear").value + " · Unknown status amount: " + money(model.spend.unknownCents) +
    " · Paid amount without category: " + money(model.unknownCategoryCents)));
  const allocation = el("article", undefined, "card pad"); allocation.style.marginTop = "14px"; allocation.append(el("h3", "Vehicle budgets"));
  const allocations = model.budget.allocations;
  if (!allocations?.length) allocation.append(el("p", "Data Pending — no allocation is recorded for this vehicle and period."));
  else table(allocation, ["Subteam", "Period", "Allocation", "Confirmed paid", "Remaining"], allocations.map(row =>
    [row.subteam, row.startDate + " → " + row.endDate, money(row.amountCents), money(row.confirmedPaidCents), money(row.remainingCents)]));
  body.append(allocation);
  const breakdowns = el("div", undefined, "grid2");
  for (const [title, rows] of [["Spending by subteam", model.subteamCosts], ["Spending by category", model.categories]]) {
    const group = el("article", undefined, "card pad"); group.append(el("h3", title), el("p", "Confirmed paid from the same imported records."));
    if (!rows?.length) group.append(el("p", "Data Pending")); else for (const row of rows) key(group, row.name, money(row.confirmedPaidCents));
    breakdowns.append(group);
  }
  body.append(breakdowns);
  const trend = el("article", undefined, "card pad"); trend.style.marginTop = "14px";
  trend.append(el("h3", "Monthly recorded spending"), el("p", "Orange: confirmed paid · Blue: encumbered · hover for amounts"));
  const wrap = el("div", undefined, "tw"), bars = el("div", undefined, "bar-chart");
  if (model.hasRecords) chart(bars, model.monthly, [["confirmedPaidCents", "Confirmed paid"], ["encumberedCents", "Encumbered"]]);
  else bars.append(el("p", "Data Pending — no vehicle-specific spending records in this period."));
  wrap.append(bars); trend.append(wrap); body.append(trend);
  const transactions = el("article", undefined, "card pad"); transactions.style.marginTop = "14px"; transactions.append(el("h3", "Related transactions"));
  if (!model.hasRecords) transactions.append(el("p", "Data Pending — no vehicle-specific records were imported."));
  else table(transactions, ["ID", "Date", "Description", "Subteam", "Category", "Status", "Amount"], model.expenses.map(row =>
    [row.id, row.date, row.description, row.subteam, row.category, row.status, money(row.amountCents)]));
  body.append(transactions, el("p", "Shared expenses are excluded. Missing classifications are not inferred from the subteam. These partial test records do not establish historical completeness."));
}
function comparison() {
  const container = $("empty"); container.style.display = "block"; container.replaceChildren();
  const selected = [...$("checks").querySelectorAll("input:checked")].map(node => vehicleList().find(row => row[0] === node.value)?.[1]).filter(Boolean);
  if (selected.length < 2) { container.append(el("b", "Select at least two vehicles")); return; }
  if (!state.data) { container.append(el("b", "Data Pending — no synchronized financial sources available.")); return; }
  const models = Finance.comparison(state.data, selected, $("vyear").value);
  container.append(el("b", "FICTIONAL TEST DATA · Recorded costs only"), el("p", "Missing amounts stay Data Pending. Historical coverage is unverified; no shared expenses are allocated to vehicles."));
  const rows = [
    ["Recorded actual cost", ...models.map(row => money(row.actualCents))],
    ["Budget allocation", ...models.map(row => money(row.budget.amountCents))],
    ["Encumbered", ...models.map(row => money(row.hasRecords ? row.spend.encumberedCents : null))],
    ...["Electrical", "Mechanical", "Solar Array", "Other"].map(category => [category + " component costs", ...models.map(row => money(row.components[category]))]),
    ["Paid cost without category", ...models.map(row => money(row.unknownCategoryCents))],
    ["Data completeness", ...models.map(row => row.historicalCoverage)],
  ];
  table(container, ["Metric", ...models.map(row => row.name)], rows);
  const wrap = el("div", undefined, "tw"), bars = el("div", undefined, "bar-chart"); bars.style.marginTop = "20px";
  chart(bars, models.map(row => ({ month: row.name, actual: row.actualCents, allocated: row.budget.amountCents })),
    [["actual", "Recorded actual"], ["allocated", "Budget allocation"]]); wrap.append(bars); container.append(el("p", "Orange: recorded actual cost · Blue: allocated budget"), wrap);
}
function dataStatus() {
  const node = connection("data", "dataConnection");
  node.append(el("p", "Fictional Expenses, Budgets and Sponsorship are imported via the existing Apps Script triggers. No new Google configuration is required for Overview or Vehicles."));
}
function render() {
  overview(); vehicleCards(); dataStatus();
  if (openedVehicle && $("modal").classList.contains("open")) vehicleDetail();
  if (compared) comparison();
}
async function load() {
  if (busy) return; busy = true;
  try {
    const response = await fetch("/api/dashboard-data", { credentials: "same-origin", cache: "no-store" });
    if (response.status === 401 || response.status === 403) {
      state = { phase: response.status === 401 ? "unauthorized" : "forbidden", data: null };
      options("osub", [], "All subteams"); options("oveh", [], "All vehicles"); options("oyear", [], "All years"); options("vyear", [], "All years");
      $("update").textContent = "Sign-in required for financial data";
    } else {
      if (!response.ok) throw Error("Unavailable");
      const data = await response.json();
      if (data.dataMode !== "fictional-test" || !data.sources || ["expenses", "budgets", "sponsorships"].some(key => data[key] !== null && !Array.isArray(data[key]))) throw Error("Invalid data");
      state = { phase: Object.values(data.sources).every(source => source.available) ? "connected" : "partial", data };
      options("osub", [...(data.expenses || []), ...(data.budgets || [])].map(row => row.subteam), "All subteams");
      options("oveh", [...(data.expenses || []), ...(data.budgets || [])].map(row => row.vehicle), "All vehicles");
      options("oyear", Finance.availableYears(data), "All years"); options("vyear", Finance.availableYears(data), "All years");
      $("update").textContent = "LAST READ · " + stamp(data.readAt);
    }
  } catch { state.phase = "error"; }
  finally { busy = false; render(); }
}
window.renderConnectedOverview = overview;
window.openConnectedVehicle = id => { openedVehicle = id; vehicleDetail(); $("modal").classList.add("open"); };
window.compareConnectedVehicles = () => { compared = true; comparison(); };
document.addEventListener("DOMContentLoaded", () => {
  $("oyear").addEventListener("change", () => { $("vyear").value = $("oyear").value; render(); });
  $("vyear").addEventListener("change", () => { $("oyear").value = $("vyear").value; render(); });
  for (const id of ["overview", "vehicles", "data"]) document.querySelector('[data-p="' + id + '"]').addEventListener("click", load);
  $("refresh").addEventListener("click", load);
  const visible = () => ["overview", "vehicles", "data"].some(id => $(id).classList.contains("active"));
  document.addEventListener("visibilitychange", () => { if (!document.hidden && visible()) load(); });
  setInterval(() => { if (!document.hidden && visible()) load(); }, 60000);
  if (["#vehicles", "#data", "#overview"].includes(location.hash)) document.querySelector('[data-p="' + location.hash.slice(1) + '"]').click();
  load();
});
