// Pure calculations shared by Overview, vehicle details and comparisons.
// All amounts are integer USD cents. null means unavailable, never a guessed 0.
export const VEHICLE_NAMES = ["Argo", "Brizo", "Calypso", "Delos"];
const lower = value => value.toLowerCase();
const sum = rows => rows.reduce((n, row) => n + row.amountCents, 0);
const scope = row => JSON.stringify([lower(row.subteam), lower(row.vehicle)]);
const is = (actual, selected) => !selected || selected === "All" || lower(actual) === lower(selected);
const inYear = (date, year) => !year || year === "All" || date.slice(0, 4) === year;
export function availableYears(data) {
  return [...new Set([
    ...(data.expenses || []).map(row => row.date.slice(0, 4)),
    ...(data.budgets || []).flatMap(row => [row.startDate.slice(0, 4), row.endDate.slice(0, 4)]),
    ...(data.sponsorships || []).map(row => (row.receivedDate || row.commitmentDate).slice(0, 4)),
  ])].sort();
}
export function spending(rows) {
  if (rows === null) return { known: false, actualCents: null, confirmedPaidCents: null, encumberedCents: null,
    unknownCents: null, unknownCount: null, recordedCents: null, count: null, complete: false };
  const paid = rows.filter(row => row.status === "Paid"), unknown = rows.filter(row => !["Paid", "Encumbered"].includes(row.status));
  return { known: true, confirmedPaidCents: sum(paid), actualCents: unknown.length ? null : sum(paid),
    encumberedCents: sum(rows.filter(row => row.status === "Encumbered")), unknownCents: sum(unknown),
    unknownCount: unknown.length, recordedCents: sum(rows), count: rows.length, complete: unknown.length === 0 };
}
export function expenseGroups(rows, field) {
  if (rows === null) return null;
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row[field])) groups.set(row[field], []);
    groups.get(row[field]).push(row);
  }
  return [...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([name, records]) => ({ name, ...spending(records) }));
}
export function funding(rows) {
  if (rows === null) return null;
  const totals = { receivedCashCents: 0, pendingCashCents: 0, receivedInKindCents: 0, pendingInKindCents: 0 };
  for (const row of rows) totals[(row.status === "Received" ? "received" : "pending") +
    (row.type === "Cash" ? "CashCents" : "InKindCents")] += row.amountCents;
  return totals;
}
export function monthly(expenses, sponsors, { year = "All", scoped = false, expenseAsOf = null, sponsorshipAsOf = null } = {}) {
  const months = new Set();
  expenses?.forEach(row => months.add(row.date.slice(0, 7)));
  if (!scoped) sponsors?.filter(row => row.status === "Received" && row.type === "Cash").forEach(row => months.add(row.receivedDate.slice(0, 7)));
  if (year !== "All") for (let m = 1; m <= 12; m++) months.add(year + "-" + String(m).padStart(2, "0"));
  return [...months].sort().map(month => {
    const spend = spending(expenses === null || expenseAsOf && month > expenseAsOf.slice(0, 7) ? null : expenses.filter(row => row.date.startsWith(month)));
    return { month, ...spend, incomeCents: sponsors === null || scoped || sponsorshipAsOf && month > sponsorshipAsOf.slice(0, 7) ? null : sum(sponsors.filter(row =>
      row.type === "Cash" && row.status === "Received" && row.receivedDate.startsWith(month))) };
  });
}
function allocationMetrics(budgets, expenses, { year, scoped }) {
  const crossesYear = year !== "All" && budgets?.some(row => row.startDate.slice(0, 4) !== year || row.endDate.slice(0, 4) !== year);
  const matched = new Set();
  const allocations = budgets === null ? null : budgets.map(budget => {
    const rows = expenses === null ? null : expenses.filter(row => scope(row) === scope(budget) && row.date >= budget.startDate && row.date <= budget.endDate);
    rows?.forEach(row => matched.add(row.id));
    const spend = spending(rows);
    return { ...budget, ...spend, remainingCents: spend.actualCents === null ? null : budget.amountCents - spend.actualCents };
  });
  const unmatched = expenses?.filter(row => !matched.has(row.id)) ?? null;
  const unmatchedSpend = spending(unmatched);
  const amountCents = budgets === null || crossesYear || scoped && budgets.length === 0 ? null : sum(budgets);
  const spend = spending(expenses);
  // Unbudgeted paid/unknown records prevent a misleading allocated balance.
  const reconciles = amountCents !== null && spend.complete && unmatchedSpend.confirmedPaidCents === 0;
  return { amountCents, allocations, crossesYear: Boolean(crossesYear), unmatched: unmatchedSpend,
    remainingCents: reconciles ? amountCents - spend.confirmedPaidCents : null,
    availableAfterCommitmentsCents: reconciles && unmatchedSpend.encumberedCents === 0 ? amountCents - spend.confirmedPaidCents - spend.encumberedCents : null,
    utilization: reconciles && amountCents > 0 ? spend.confirmedPaidCents / amountCents : null };
}
export function overview(data, filters = {}) {
  const { subteam = "All", vehicle = "All", year = "All" } = filters;
  const scoped = subteam !== "All" || vehicle !== "All";
  const expenses = data.expenses === null ? null : data.expenses.filter(row => is(row.subteam, subteam) && is(row.vehicle, vehicle) && inYear(row.date, year));
  const budgets = data.budgets === null ? null : data.budgets.filter(row => is(row.subteam, subteam) && is(row.vehicle, vehicle) &&
    (year === "All" || row.startDate <= year + "-12-31" && row.endDate >= year + "-01-01"));
  const sponsors = data.sponsorships === null ? null : data.sponsorships.filter(row => inYear(row.receivedDate || row.commitmentDate, year));
  return { expenses, budgets, spend: spending(expenses), budget: allocationMetrics(budgets, expenses, { year, scoped }),
    funding: funding(sponsors), incomeIsOrganizationWide: scoped,
    monthly: monthly(expenses, sponsors, { year, scoped, expenseAsOf: data.sources?.expenses?.sourceUpdatedAt,
      sponsorshipAsOf: data.sources?.sponsorships?.sourceUpdatedAt }), categories: expenseGroups(expenses, "category"),
    subteams: [...new Set([...(budgets || []).map(row => row.subteam), ...(expenses || []).map(row => row.subteam)])].sort()
      .map(name => ({ name, spend: spending(expenses === null ? null : expenses.filter(row => lower(row.subteam) === lower(name))),
        budget: allocationMetrics(budgets === null ? null : budgets.filter(row => lower(row.subteam) === lower(name)),
          expenses === null ? null : expenses.filter(row => lower(row.subteam) === lower(name)), { year, scoped: true }) })),
    recent: expenses === null ? null : expenses.slice().sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)).slice(0, 8),
  };
}
export function vehicle(data, name, year = "All") {
  const result = overview(data, { vehicle: name, year });
  const hasRecords = result.expenses !== null && result.expenses.length > 0;
  const paidRows = result.expenses?.filter(row => row.status === "Paid") ?? null;
  const classified = paidRows !== null && paidRows.every(row => row.category !== "Uncategorized");
  const categories = ["Electrical", "Mechanical", "Solar Array", "Other"];
  const components = Object.fromEntries(categories.map(category => [category,
    !hasRecords || !result.spend.complete || !classified ? null : sum(paidRows.filter(row =>
      category === "Other" ? !["Electrical", "Mechanical", "Solar Array"].includes(row.category) : row.category === category))]));
  return { name, ...result, actualCents: hasRecords ? result.spend.actualCents : null,
    hasRecords, historicalCoverage: hasRecords ? "Partial test records" : "Data Pending", components,
    subteamCosts: expenseGroups(result.expenses, "subteam"),
    unknownCategoryCents: paidRows === null ? null : sum(paidRows.filter(row => row.category === "Uncategorized")) };
}
export function comparison(data, selected, year = "All") {
  return [...new Set(selected)].filter(name => VEHICLE_NAMES.includes(name)).map(name => vehicle(data, name, year));
}
