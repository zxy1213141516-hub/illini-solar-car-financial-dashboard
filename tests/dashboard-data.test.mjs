import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { D1 } from "./helpers/d1.mjs";
import { rawFinance, now } from "./helpers/finance-fixture.mjs";
import { readDashboardData } from "../server/dashboard-data.mjs";
import { signatureFor, ingestExpenses } from "../server/expense-sync.mjs";
import { ingestBudgets } from "../server/budget-sync.mjs";
import { ingestSponsorships } from "../server/sponsorship-sync.mjs";
const get = () => new Request("https://dashboard.test/api/dashboard-data"), user = { userId: "approved" };
const environment = () => ({ DB: new D1(), EXPENSES_READER_IDS: "approved", EXPENSES_SYNC_SECRET: randomBytes(32).toString("base64url") });
async function populate(env, selected = ["expenses", "budgets", "sponsorships"]) {
  const raw = rawFinance(), ingest = { expenses: ingestExpenses, budgets: ingestBudgets, sponsorships: ingestSponsorships };
  for (const key of selected) {
    const body = JSON.stringify(raw[key]), timestamp = String(now), id = randomUUID();
    const signature = await signatureFor(env.EXPENSES_SYNC_SECRET, timestamp, id, body);
    const request = new Request("https://dashboard.test/api/sync/" + key, { method: "POST", body,
      headers: { "Content-Type": "application/json", "X-Sync-Timestamp": timestamp, "X-Sync-Request-Id": id, "X-Sync-Signature": signature } });
    assert.equal((await ingest[key](request, env, now)).status, 200);
  }
}
test("combined endpoint authorizes before querying and rejects unsafe methods/spoofing", async () => {
  const env = environment(); let queries = 0; const original = env.DB.prepare.bind(env.DB);
  env.DB.prepare = sql => { queries++; return original(sql); };
  assert.equal((await readDashboardData(get(), env, null, now)).status, 401);
  assert.equal((await readDashboardData(get(), env, { userId: "other" }, now)).status, 403);
  assert.equal((await readDashboardData(new Request(get(), { method: "POST" }), env, user, now)).status, 405);
  assert.equal(queries, 0);
  env.EXPENSES_READER_IDS = ""; env.EXPENSES_READER_EMAILS = "approved@example.test";
  assert.equal((await readDashboardData(get(), env, { userId: "scoped", email: "APPROVED@example.test" }, now)).status, 200);
  assert.equal((await readDashboardData(new Request(get().url + "?email=approved@example.test"), env, { userId: "other" }, now)).status, 403);
});
test("one read returns all three real stored snapshots, correct timestamps and private cache policy", async () => {
  const env = environment(); await populate(env); const queries = [], original = env.DB.prepare.bind(env.DB);
  env.DB.prepare = sql => { queries.push(sql); return original(sql); };
  const response = await readDashboardData(get(), env, user, now + 1000), data = await response.json();
  assert.equal(queries.length, 1); assert.match(queries[0], /UNION ALL/);
  assert.equal(data.expenses.length, 4); assert.equal(data.budgets.length, 4); assert.equal(data.sponsorships.length, 4);
  assert.equal(data.readAt, new Date(now + 1000).toISOString());
  assert.ok(Object.values(data.sources).every(source => source.available && source.lastSuccessfulSync === new Date(now).toISOString()));
  assert.equal(response.headers.get("Cache-Control"), "private, no-store"); assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  assert.ok(!JSON.stringify(data).includes(env.EXPENSES_SYNC_SECRET));
});
test("missing sources are explicitly null and not synthesized zero datasets", async () => {
  const env = environment(); await populate(env, ["expenses"]);
  const data = await (await readDashboardData(get(), env, user, now)).json();
  assert.equal(data.expenses.length, 4); assert.equal(data.budgets, null); assert.equal(data.sponsorships, null);
  assert.equal(data.sources.budgets.available, false); assert.equal(data.sources.budgets.lastSuccessfulSync, null);
});
test("unavailable storage or unsupported stored data cannot leak or return financial fallback", async () => {
  const env = environment(); await populate(env);
  env.DB.sql.prepare("UPDATE expense_snapshots SET payload_json = ?").run(JSON.stringify({ dataMode: "real", currency: "USD", expenses: [] }));
  const response = await readDashboardData(get(), env, user, now); assert.equal(response.status, 503);
  assert.equal((await response.json()).expenses, undefined);
  env.DB.prepare = () => { throw Error("private database detail"); };
  const failed = await readDashboardData(get(), env, user, now); assert.equal(failed.status, 503);
  assert.ok(!(await failed.text()).includes("private database detail"));
});
