import test from "node:test";
import assert from "node:assert/strict";
import * as Finance from "../public/finance-model.mjs";
import { reconcileBudgets } from "../server/budget-sync.mjs";
import { summarizeSponsorships } from "../server/sponsorship-sync.mjs";
import { financeFixture } from "./helpers/finance-fixture.mjs";
test("Overview reconciles known test values and dedicated budget/sponsor calculations", async () => {
  const data = await financeFixture(), view = Finance.overview(data);
  assert.equal(view.budget.amountCents, 1000000); assert.equal(view.spend.actualCents, 550000);
  assert.equal(view.spend.encumberedCents, 60000); assert.equal(view.budget.remainingCents, 450000);
  assert.equal(view.budget.availableAfterCommitmentsCents, 390000); assert.equal(view.budget.utilization, 0.55);
  assert.deepEqual(view.funding, summarizeSponsorships(data.sponsorships));
  assert.equal(view.budget.remainingCents, reconcileBudgets(data.budgets, data.expenses).allocations.reduce((n, row) => n + row.remainingCents, 0));
  assert.equal(view.categories.reduce((n, row) => n + row.confirmedPaidCents, 0), 550000);
  assert.equal(view.subteams.reduce((n, row) => n + row.spend.confirmedPaidCents, 0), 550000);
  assert.equal(view.recent[0].description, "Testing Equipment"); assert.equal(view.recent[0].status, "Encumbered");
});
test("all four individual vehicles agree with Overview scopes; Delos has explicit zero Paid and $600 encumbered", async () => {
  const data = await financeFixture();
  const expected = [["Argo", 250000, 400000], ["Brizo", 120000, 200000], ["Calypso", 180000, 300000], ["Delos", 0, 100000]];
  for (const [name, actual, budget] of expected) {
    const vehicle = Finance.vehicle(data, name), overview = Finance.overview(data, { vehicle: name });
    assert.equal(vehicle.actualCents, actual); assert.equal(vehicle.budget.amountCents, budget);
    assert.equal(vehicle.actualCents, overview.spend.actualCents); assert.equal(vehicle.historicalCoverage, "Partial test records");
  }
  assert.equal(Finance.vehicle(data, "Delos").spend.encumberedCents, 60000);
});
test("missing source or vehicle history stays null, distinct from an explicit zero budget", async () => {
  const data = await financeFixture(); data.expenses = null; data.budgets = null; data.sponsorships = null;
  const view = Finance.overview(data); assert.equal(view.spend.actualCents, null); assert.equal(view.budget.amountCents, null); assert.equal(view.funding, null);
  const empty = await financeFixture(); empty.expenses = []; empty.budgets = [];
  assert.equal(Finance.overview(empty).spend.actualCents, 0); assert.equal(Finance.overview(empty).budget.amountCents, 0);
  assert.equal(Finance.vehicle(empty, "Argo").actualCents, null); assert.equal(Finance.vehicle(empty, "Argo").budget.amountCents, null);
  empty.budgets = [{ id: "zero", subteam: "Electrical", vehicle: "Argo", startDate: "2026-01-01", endDate: "2026-12-31", amountCents: 0 }];
  assert.equal(Finance.vehicle(empty, "Argo").budget.amountCents, 0);
});
test("unknown statuses prevent total actual/remaining/utilization but expose confirmed amounts", async () => {
  const data = await financeFixture(); data.expenses.find(row => row.vehicle === "Argo").status = "Not provided";
  const view = Finance.overview(data); assert.equal(view.spend.actualCents, null); assert.equal(view.spend.confirmedPaidCents, 300000);
  assert.equal(view.spend.unknownCents, 250000); assert.equal(view.budget.remainingCents, null); assert.equal(view.budget.utilization, null);
  assert.equal(Finance.vehicle(data, "Argo").actualCents, null);
});
test("Shared expenses are counted once at organization scope and excluded from each vehicle", async () => {
  const data = await financeFixture(); data.expenses.push({ id: "shared", date: "2026-10-10", description: "Shared", amountCents: 10000,
    vehicle: "Shared / Unassigned", subteam: "Operations", category: "Operations", status: "Paid" });
  const view = Finance.overview(data); assert.equal(view.spend.actualCents, 560000); assert.equal(view.budget.unmatched.confirmedPaidCents, 10000);
  assert.equal(view.budget.remainingCents, null);
  assert.equal(Finance.comparison(data, Finance.VEHICLE_NAMES).reduce((n, row) => n + row.actualCents, 0), 550000);
});
test("missing component classifications never become invented electrical/mechanical costs", async () => {
  const data = await financeFixture(), a = Finance.vehicle(data, "Argo");
  assert.equal(a.components.Electrical, null); assert.equal(a.components.Mechanical, null); assert.equal(a.unknownCategoryCents, 250000);
  data.expenses.find(row => row.vehicle === "Argo").category = "Electrical";
  const classified = Finance.vehicle(data, "Argo"); assert.equal(classified.components.Electrical, 250000); assert.equal(classified.components.Mechanical, 0);
});
test("monthly income excludes pending and in-kind and follows Received Date; annual view has all 12 months", async () => {
  const data = await financeFixture(); data.sponsorships[0].commitmentDate = "2026-09-01";
  const all = Finance.overview(data); assert.equal(all.monthly.length, 1); assert.equal(all.monthly[0].month, "2026-10");
  assert.equal(all.monthly[0].incomeCents, 500000); assert.equal(all.monthly[0].actualCents, 550000);
  const annual = Finance.overview(data, { year: "2026" }); assert.equal(annual.monthly.length, 12);
  assert.equal(annual.monthly[0].incomeCents, 0); assert.equal(annual.monthly[9].incomeCents, 500000);
  assert.equal(annual.monthly[10].incomeCents, null); assert.equal(annual.monthly[10].actualCents, null);
  assert.ok(Finance.overview(data, { vehicle: "Argo" }).monthly.every(row => row.incomeCents === null));
});
test("multi-year budgets are not prorated; out-of-range expenses stay outside allocations", async () => {
  const data = await financeFixture(); data.budgets[0].startDate = "2025-10-01";
  const annual = Finance.overview(data, { year: "2026" }); assert.equal(annual.budget.crossesYear, true);
  assert.equal(annual.budget.amountCents, null); assert.equal(annual.budget.remainingCents, null);
  assert.equal(Finance.overview(data).budget.amountCents, 1000000);
  data.expenses.find(row => row.vehicle === "Argo").date = "2027-01-01";
  assert.equal(Finance.overview(data).budget.unmatched.confirmedPaidCents, 250000);
});
test("case-insensitive scopes, comparison deduplication and unavailable vehicle selection are deterministic", async () => {
  const data = await financeFixture(); data.expenses.find(row => row.vehicle === "Argo").vehicle = "argo";
  assert.equal(Finance.overview(data, { subteam: "electrical", vehicle: "ARGO" }).spend.actualCents, 250000);
  assert.deepEqual(Finance.comparison(data, ["Argo", "Argo", "Unknown", "Brizo"]).map(row => row.name), ["Argo", "Brizo"]);
  assert.deepEqual(Finance.availableYears(data), ["2026"]);
});
