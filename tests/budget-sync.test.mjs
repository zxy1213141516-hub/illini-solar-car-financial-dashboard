import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { normalizeBudgets, ingestBudgets, readBudgets, reconcileBudgets } from "../server/budget-sync.mjs";
import { ingestExpenses, normalizePayload, readExpenses, signatureFor, MAX_BYTES } from "../server/expense-sync.mjs";
const now = Date.parse("2026-10-21T00:00:00Z");
export const budgetFixture = () => ({ dataMode: "fictional-test", lastUpdated: new Date(now).toISOString(), totalBudget: 10000,
  budgets: [
    ["TEST-B001", "Electrical", "Argo", 4000], ["TEST-B002", "Mechanical", "Brizo", 2000],
    ["TEST-B003", "Electrical", "Calypso", 3000], ["TEST-B004", "Operations", "Delos", 1000],
  ].map(([id, subteam, vehicle, amount]) => ({ "Budget ID": id, "Start Date": "2026-01-01", "End Date": "2026-12-31",
    Subteam: subteam, Vehicle: vehicle, "Budget Amount": amount })) });
export const expenseFixture = () => ({ dataMode: "fictional-test", lastUpdated: new Date(now).toISOString(), totalExpenses: 6100,
  expenses: [
    ["2026-10-01", "Solar Cells", 2500, "Electrical", "Argo"],
    ["2026-10-05", "Carbon Fiber", 1200, "Mechanical", "Brizo"],
    ["2026-10-10", "Battery Components", 1800, "Electrical", "Calypso"],
    ["2026-10-15", "Testing Equipment", 600, "Operations", "Delos"],
  ].map(([date, description, amount, subteam, vehicle]) => ({ Date: date, Description: description, Amount: amount, Subteam: subteam, Vehicle: vehicle })) });
class D1 {
  constructor() {
    this.sql = new DatabaseSync(":memory:");
    for (const name of readdirSync(new URL("../drizzle", import.meta.url)).filter(x => x.endsWith(".sql")).sort()) {
      this.sql.exec(readFileSync(new URL("../drizzle/" + name, import.meta.url), "utf8"));
    }
  }
  prepare(sql) {
    const db = this.sql;
    return { args: [], bind(...args) { this.args = args; return this; },
      async first() { return db.prepare(sql).get(...this.args) || null; },
      run() { return { meta: { changes: Number(db.prepare(sql).run(...this.args).changes) } }; } };
  }
  async batch(statements) {
    this.sql.exec("BEGIN");
    try { const result = statements.map(x => x.run()); this.sql.exec("COMMIT"); return result; }
    catch (error) { this.sql.exec("ROLLBACK"); throw error; }
  }
}
const environment = () => ({ DB: new D1(), EXPENSES_SYNC_SECRET: randomBytes(32).toString("base64url"), EXPENSES_READER_IDS: "approved" });
export async function signed(env, payload, options = {}) {
  const body = options.raw ?? JSON.stringify(payload), timestamp = String(options.now ?? now), id = options.id ?? randomUUID();
  const signature = await signatureFor(options.secret ?? env.EXPENSES_SYNC_SECRET, timestamp, id, body);
  return new Request("https://dashboard.test/api/sync/" + (payload?.budgets ? "budgets" : "expenses"), {
    method: "POST", body, headers: { "Content-Type": "application/json", "X-Sync-Timestamp": timestamp,
      "X-Sync-Request-Id": id, "X-Sync-Signature": signature } });
}
const get = () => new Request("https://dashboard.test/api/budgets");
const user = { userId: "approved" };
test("four allocation rows reconcile to $10,000 with stable IDs/order", async () => {
  const f = budgetFixture(), result = await normalizeBudgets(f, now);
  assert.equal(result.payload.totalCents, 1000000); assert.equal(result.payload.budgets.length, 4);
  f.budgets.reverse(); assert.equal((await normalizeBudgets(f, now)).contentHash, result.contentHash);
});
test("reject duplicate IDs, overlapping scopes, bad dates, money, totals and real data", async () => {
  const variants = [f => f.dataMode = "real", f => delete f.dataMode, f => f.privateAccount = "no",
    f => f.totalBudget++, f => f.budgets[0]["Budget ID"] = "", f => f.budgets[1]["Budget ID"] = "TEST-B001",
    f => f.budgets[0]["Start Date"] = "2026-02-30", f => f.budgets[0]["End Date"] = "2025-01-01",
    f => f.budgets[0]["Budget Amount"] = "4000", f => f.budgets[0]["Budget Amount"] = -1,
    f => f.budgets[0]["Budget Amount"] = 1.001, f => f.budgets[0]["Budget Amount"] = 1000001,
    f => f.lastUpdated = "2026-02-30T00:00:00Z", f => f.lastUpdated = new Date(now + 400000).toISOString(),
    f => { f.budgets[1].Subteam = "electrical"; f.budgets[1].Vehicle = "ARGO"; },
  ];
  for (const change of variants) { const f = budgetFixture(); change(f); await assert.rejects(() => normalizeBudgets(f, now)); }
});
test("inclusive non-overlapping periods, zero allocations and Shared are explicit", async () => {
  const f = budgetFixture(); f.budgets = [f.budgets[0], { ...f.budgets[0], "Budget ID": "next" }]; f.totalBudget = 8000;
  f.budgets[0]["End Date"] = "2026-06-30"; f.budgets[1]["Start Date"] = "2026-07-01";
  assert.equal((await normalizeBudgets(f, now)).payload.budgets.length, 2);
  f.budgets[1]["Start Date"] = "2026-06-30"; await assert.rejects(() => normalizeBudgets(f, now));
  f.budgets = [{ ...f.budgets[0], "Budget Amount": 0 }]; delete f.budgets[0].Vehicle; f.totalBudget = 0;
  const b = (await normalizeBudgets(f, now)).payload.budgets[0]; assert.equal(b.vehicle, "Shared / Unassigned");
  assert.equal(reconcileBudgets([b], []).allocations[0].utilization, null);
});
test("original $6,100 with no status does not become paid or an invented remaining balance", async () => {
  const budgets = (await normalizeBudgets(budgetFixture(), now)).payload.budgets;
  const expenses = (await normalizePayload(expenseFixture(), now)).payload.expenses;
  const result = reconcileBudgets(budgets, expenses);
  assert.equal(result.unmatchedCount, 0);
  assert.equal(result.allocations.reduce((n, row) => n + row.unclassifiedCents, 0), 610000);
  assert.ok(result.allocations.every(row => !row.complete && row.remainingCents === null && row.utilization === null));
  assert.ok(reconcileBudgets(budgets, null).allocations.every(row => row.paidCents === null));
});
test("known paid, encumbered, unmatched Shared, outside period, zero and overspending stay separate", async () => {
  const budgets = (await normalizeBudgets(budgetFixture(), now)).payload.budgets;
  const input = expenseFixture(); input.expenses[0]["Financial Status"] = "Paid";
  input.expenses[1]["Financial Status"] = "Encumbered";
  input.expenses[2]["Financial Status"] = "Paid"; input.expenses[2].Amount = 3500; input.totalExpenses += 1700;
  input.expenses[3].Vehicle = "Shared / Unassigned";
  const expenses = (await normalizePayload(input, now)).payload.expenses;
  const result = reconcileBudgets(budgets, expenses), argo = result.allocations[0], brizo = result.allocations[1];
  assert.equal(argo.remainingCents, 150000); assert.equal(argo.utilization, 0.625);
  assert.equal(brizo.paidCents, 0); assert.equal(brizo.encumberedCents, 120000);
  assert.equal(brizo.remainingCents, 200000); assert.equal(brizo.availableAfterCommitmentsCents, 80000);
  assert.equal(result.allocations[2].remainingCents, -50000);
  assert.equal(result.unmatchedCount, 1); assert.equal(result.unmatchedCents, 60000);
  expenses[0].date = "2027-01-01"; assert.equal(reconcileBudgets(budgets, expenses).unmatchedCount, 2);
});
test("budget endpoint authenticates; signed snapshot + duplicate retry + authorized expense join", async () => {
  const env = environment(), request = await signed(env, budgetFixture());
  assert.equal((await readBudgets(get(), env, null, now)).status, 401);
  assert.equal((await readBudgets(get(), env, { userId: "other" }, now)).status, 403);
  assert.equal((await (await readBudgets(get(), env, user, now)).json()).status, "awaiting-first-sync");
  assert.equal((await ingestBudgets(request.clone(), env, now)).status, 200);
  assert.equal((await (await ingestBudgets(request.clone(), env, now)).json()).duplicate, true);
  const waiting = await (await readBudgets(get(), env, user, now)).json();
  assert.equal(waiting.expenseConnection.available, false); assert.equal(waiting.allocations[0].remainingCents, null);
  await ingestExpenses(await signed(env, expenseFixture()), env, now);
  const response = await readBudgets(get(), env, user, now);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store"); assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  const data = await response.json(); assert.equal(data.totalCents, 1000000); assert.equal(data.expenseConnection.available, true);
  assert.equal(data.allocations[0].unclassifiedCents, 250000);
  // Budget snapshots do not expire merely because nobody has edited a sheet.
  assert.equal((await (await readBudgets(get(), env, user, now + 86400000)).json()).status, "connected");
});
test("corrections and deletions replace only budget snapshot; stale/conflicting writes are rejected", async () => {
  const env = environment(); await ingestExpenses(await signed(env, expenseFixture()), env, now);
  await ingestBudgets(await signed(env, budgetFixture()), env, now);
  const next = budgetFixture(); next.lastUpdated = new Date(now + 1000).toISOString();
  next.budgets.pop(); next.budgets[0]["Budget Amount"] = 4500; next.totalBudget = 9500;
  assert.equal((await ingestBudgets(await signed(env, next, { now: now + 1000 }), env, now + 1000)).status, 200);
  const data = await (await readBudgets(get(), env, user, now + 1000)).json();
  assert.equal(data.budgets.length, 3); assert.equal(data.totalCents, 950000); assert.equal(data.unmatchedCount, 1);
  assert.equal((await (await readExpenses(get(), env, user, now)).json()).totalCents, 610000);
  assert.equal((await ingestBudgets(await signed(env, budgetFixture()), env, now + 1000)).status, 409);
  const conflict = structuredClone(next); conflict.budgets[0]["Budget Amount"]++; conflict.totalBudget++;
  assert.equal((await ingestBudgets(await signed(env, conflict, { now: now + 1000 }), env, now + 1000)).status, 409);
});
test("invalid authentication, wrong route payload, oversized data and failed writes preserve last budget", async () => {
  const env = environment(); await ingestBudgets(await signed(env, budgetFixture()), env, now);
  assert.equal((await ingestBudgets(await signed(env, budgetFixture(), { secret: "wrong" }), env, now)).status, 401);
  assert.equal((await ingestBudgets(await signed(env, budgetFixture(), { now: now - 400000 }), env, now)).status, 401);
  assert.equal((await ingestBudgets(await signed(env, expenseFixture()), env, now)).status, 400);
  assert.equal((await ingestExpenses(await signed(env, budgetFixture()), env, now)).status, 400);
  assert.equal((await ingestBudgets(await signed(env, null, { raw: "x".repeat(MAX_BYTES + 1) }), env, now)).status, 413);
  const next = budgetFixture(); next.lastUpdated = new Date(now + 1000).toISOString();
  const batch = env.DB.batch; env.DB.batch = async () => { throw Error("storage unavailable"); };
  assert.equal((await ingestBudgets(await signed(env, next), env, now + 1000)).status, 503);
  env.DB.batch = batch;
  assert.equal((await (await readBudgets(get(), env, user, now + 1000)).json()).lastSuccessfulSync, new Date(now).toISOString());
});
