import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { normalizePayload, ingestExpenses, readExpenses, signatureFor, MAX_BYTES } from "../server/expense-sync.mjs";
const now = Date.parse("2026-10-21T00:00:00.000Z");
const fixture = () => ({
  dataMode: "fictional-test", lastUpdated: new Date(now).toISOString(), totalExpenses: 6100,
  expenses: [
    { Date: "2026-10-01", Description: "Solar Cells", Amount: 2500, Subteam: "Electrical", Vehicle: "Argo" },
    { Date: "2026-10-05", Description: "Carbon Fiber", Amount: 1200, Subteam: "Mechanical", Vehicle: "Brizo" },
    { Date: "2026-10-10", Description: "Battery Components", Amount: 1800, Subteam: "Electrical", Vehicle: "Calypso" },
    { Date: "2026-10-15", Description: "Testing Equipment", Amount: 600, Subteam: "Operations", Vehicle: "Delos" },
  ],
});
// Runs the actual generated migration and production SQL in SQLite; no fake
// statement matching. D1's atomic batch behavior is modeled explicitly.
class D1 {
  constructor() {
    this.sql = new DatabaseSync(":memory:");
    for (const name of readdirSync(new URL("../drizzle", import.meta.url)).filter(x => x.endsWith(".sql")).sort()) {
      this.sql.exec(readFileSync(new URL("../drizzle/" + name, import.meta.url), "utf8"));
    }
  }
  prepare(sql) {
    const db = this.sql;
    return {
      args: [],
      bind(...args) { this.args = args; return this; },
      async first() { return db.prepare(sql).get(...this.args) || null; },
      run() { return { meta: { changes: Number(db.prepare(sql).run(...this.args).changes) } }; },
    };
  }
  async batch(statements) {
    this.sql.exec("BEGIN");
    try { const result = statements.map(x => x.run()); this.sql.exec("COMMIT"); return result; }
    catch (error) { this.sql.exec("ROLLBACK"); throw error; }
  }
}
function env() { return { DB: new D1(), EXPENSES_SYNC_SECRET: randomBytes(32).toString("base64url"), EXPENSES_READER_IDS: "approved-user" }; }
async function signed(e, payload, options = {}) {
  const body = options.raw ?? JSON.stringify(payload);
  const timestamp = String(options.timestamp ?? now);
  const id = options.id || randomUUID();
  const signature = await signatureFor(options.secret || e.EXPENSES_SYNC_SECRET, timestamp, id, body);
  return new Request("https://dashboard.example/api/sync/expenses", { method: "POST", body,
    headers: { "Content-Type": "application/json", "X-Sync-Timestamp": timestamp,
      "X-Sync-Request-Id": id, "X-Sync-Signature": signature } });
}
const get = () => new Request("https://dashboard.example/api/expenses");
const user = { userId: "approved-user" };
test("sample reconciles to 4 rows and $6,100; no invented statuses/categories", async () => {
  const normalized = await normalizePayload(fixture(), now);
  assert.equal(normalized.payload.totalCents, 610000);
  assert.equal(normalized.payload.expenses.length, 4);
  assert.ok(normalized.payload.expenses.every(x => x.status === "Not provided" && x.category === "Uncategorized"));
});
test("integer cents, zero, valid explicit status and empty snapshot", async () => {
  const f = fixture(); f.expenses = [{ ...f.expenses[0], Amount: 0.1, "Financial Status": "Paid" }]; f.totalExpenses = 0.1;
  assert.equal((await normalizePayload(f, now)).payload.totalCents, 10);
  f.expenses[0].Amount = 0; f.totalExpenses = 0;
  assert.equal((await normalizePayload(f, now)).payload.totalCents, 0);
  f.expenses = []; assert.equal((await normalizePayload(f, now)).payload.expenses.length, 0);
});
test("reject real/unmarked, extra fields, wrong totals, invalid dates/amounts/status", async () => {
  const variants = [
    f => delete f.dataMode, f => f.dataMode = "real",
    f => f.accountNumber = "private", f => f.totalExpenses++,
    f => f.expenses[0].Date = "2026-02-30", f => f.expenses[0].Amount = -1,
    f => f.expenses[0].Amount = "2500", f => f.expenses[0].Amount = 1.001,
    f => f.expenses[0]["Financial Status"] = "Approved", f => f.expenses[0].Description = "",
    f => f.expenses[0].Amount = 1000001, f => f.lastUpdated = "tomorrow",
    f => f.lastUpdated = new Date(now + 999999).toISOString(),
  ];
  for (const change of variants) { const f = fixture(); change(f); await assert.rejects(() => normalizePayload(f, now)); }
});
test("reject duplicate rows/IDs; explicit unique IDs allow identical legitimate records", async () => {
  const f = fixture(); f.expenses = [f.expenses[0], { ...f.expenses[0] }]; f.totalExpenses = 5000;
  await assert.rejects(() => normalizePayload(f, now));
  f.expenses[0]["Transaction ID"] = "a"; f.expenses[1]["Transaction ID"] = "b";
  assert.equal((await normalizePayload(f, now)).payload.expenses.length, 2);
  f.expenses[1]["Transaction ID"] = "a"; await assert.rejects(() => normalizePayload(f, now));
});
test("request order does not change normalized snapshot hash", async () => {
  const a = fixture(), b = fixture(); b.expenses.reverse();
  assert.equal((await normalizePayload(a, now)).contentHash, (await normalizePayload(b, now)).contentHash);
});
test("signed ingestion, persistence, permitted read, and exact retry", async () => {
  const e = env(), request = await signed(e, fixture());
  assert.equal((await ingestExpenses(request.clone(), e, now)).status, 200);
  const retry = await (await ingestExpenses(request.clone(), e, now)).json(); assert.equal(retry.duplicate, true);
  const response = await readExpenses(get(), e, user, now);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  const data = await response.json();
  assert.equal(data.totalCents, 610000); assert.equal(data.expenses.length, 4);
  assert.equal(data.lastSuccessfulSync, new Date(now).toISOString()); assert.equal(data.status, "connected");
});
test("new sync replaces corrections/deletions instead of appending", async () => {
  const e = env(); await ingestExpenses(await signed(e, fixture()), e, now);
  const next = fixture(); next.expenses.pop(); next.expenses[0].Amount = 2000;
  next.totalExpenses = 5000; next.lastUpdated = new Date(now + 1000).toISOString();
  assert.equal((await ingestExpenses(await signed(e, next, { timestamp: now + 1000 }), e, now + 1000)).status, 200);
  const data = await (await readExpenses(get(), e, user, now + 1000)).json();
  assert.equal(data.expenses.length, 3); assert.equal(data.totalCents, 500000);
  assert.equal(e.DB.sql.prepare("SELECT count(*) AS n FROM expense_snapshots").get().n, 1);
});
test("stale snapshot, conflicting timestamp, and reused request ID cannot overwrite data", async () => {
  const e = env(), id = randomUUID();
  await ingestExpenses(await signed(e, fixture(), { id }), e, now);
  const old = fixture(); old.lastUpdated = new Date(now - 1000).toISOString();
  const oldReq = await signed(e, old);
  assert.equal((await ingestExpenses(oldReq.clone(), e, now)).status, 409);
  assert.equal((await ingestExpenses(oldReq.clone(), e, now)).status, 409);
  const conflict = fixture(); conflict.expenses[0].Description = "Different";
  assert.equal((await ingestExpenses(await signed(e, conflict), e, now)).status, 409);
  conflict.lastUpdated = new Date(now + 1000).toISOString();
  assert.equal((await ingestExpenses(await signed(e, conflict, { id }), e, now)).status, 409);
  assert.equal((await (await readExpenses(get(), e, user, now)).json()).totalCents, 610000);
});
test("authentication fails closed; timestamp, signature, size and media checks", async () => {
  const e = env();
  assert.equal((await ingestExpenses(await signed(e, fixture(), { secret: "wrong" }), e, now)).status, 401);
  assert.equal((await ingestExpenses(await signed(e, fixture(), { timestamp: now - 360000 }), e, now)).status, 401);
  assert.equal((await ingestExpenses(await signed(e, fixture()), { ...e, EXPENSES_SYNC_SECRET: "" }, now)).status, 503);
  assert.equal((await ingestExpenses(await signed(e, null, { raw: "a".repeat(MAX_BYTES + 1) }), e, now)).status, 413);
  assert.equal((await ingestExpenses(await signed(e, null, { raw: "{broken" }), e, now)).status, 400);
  const bad = await signed(e, fixture()); bad.headers.set("Content-Type", "text/plain");
  assert.equal((await ingestExpenses(bad, e, now)).status, 415);
  const tampered = await signed(e, fixture()); tampered.headers.set("X-Sync-Signature", "0".repeat(64));
  assert.equal((await ingestExpenses(tampered, e, now)).status, 401);
});
test("read requires both login and approved Site user ID; awaiting/stale states", async () => {
  const e = env();
  assert.equal((await readExpenses(get(), e, null, now)).status, 401);
  assert.equal((await readExpenses(get(), e, { userId: "other" }, now)).status, 403);
  assert.equal((await readExpenses(get(), { ...e, EXPENSES_READER_IDS: "" }, user, now)).status, 403);
  assert.equal((await (await readExpenses(get(), e, user, now)).json()).status, "awaiting-first-sync");
  await ingestExpenses(await signed(e, fixture()), e, now);
  assert.equal((await (await readExpenses(get(), e, user, now + 31 * 60000)).json()).status, "stale");
});
test("validation/storage failures preserve prior successful data", async () => {
  const e = env(); await ingestExpenses(await signed(e, fixture()), e, now);
  const bad = fixture(); bad.totalExpenses = 999;
  assert.equal((await ingestExpenses(await signed(e, bad), e, now)).status, 400);
  const originalBatch = e.DB.batch; e.DB.batch = async () => { throw new Error("simulated"); };
  const next = fixture(); next.lastUpdated = new Date(now + 1000).toISOString();
  assert.equal((await ingestExpenses(await signed(e, next), e, now + 1000)).status, 503);
  e.DB.batch = originalBatch;
  assert.equal((await (await readExpenses(get(), e, user, now)).json()).lastSuccessfulSync, new Date(now).toISOString());
});
test("confirmed login email authorizes scoped ID without granting a Google domain or anonymous access", async () => {
  const e = { ...env(), EXPENSES_READER_IDS: "", EXPENSES_READER_EMAILS: " approved@example.test " };
  const r = await readExpenses(get(), e, { userId: "site-scoped-id", email: "APPROVED@example.test" }, now);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, "awaiting-first-sync");
  assert.equal((await readExpenses(get(), e, { userId: "other", email: "other@example.test" }, now)).status, 403);
  assert.equal((await readExpenses(get(), e, { userId: "other", email: "approved+tag@example.test" }, now)).status, 403);
  assert.equal((await readExpenses(get(), e, { email: "approved@example.test" }, now)).status, 401);
  assert.equal((await readExpenses(get(), e, null, now)).status, 401);
  const spoof = new Request("https://dashboard.example/api/expenses?email=approved@example.test", {
    headers: { "x-reader-email": "approved@example.test" },
  });
  assert.equal((await readExpenses(spoof, e, { userId: "other" }, now)).status, 403);
});
test("existing layout, vehicle photos and connected-page markup are preserved", () => {
  const original = readFileSync(new URL("./fixtures/history-baselines/dashboard.html", import.meta.url), "utf8");
  const current = readFileSync(new URL("../dashboard.html", import.meta.url), "utf8");
  assert.equal(current.match(/<style>[\s\S]*?<\/style>/)[0], original.match(/<style>[\s\S]*?<\/style>/)[0]);
  const vehicleRenderer = current.match(/^function vehicles\(\).+$/m)[0]
    .replace('<button class="vehicle-details link" type="button" aria-haspopup="dialog">Details →</button>', '<span class="link">Details →</span>');
  assert.equal(vehicleRenderer, original.match(/^function vehicles\(\).+$/m)[0]);
  const oldVehicles = original.match(/,V=(.+),sum=/)[1];
  const newVehicles = current.match(/^const V=(.+);window.illiniVehicles=V;/m)[1];
  assert.equal(newVehicles, oldVehicles);
  for (const page of ["expenses", "budgets", "sponsorship"]) {
    const section = text => text.match(new RegExp('<section class="page" id="' + page + '">[\\s\\S]*?<\\/section>'))[0];
    assert.equal(section(current), section(original));
  }
  assert.ok(!current.includes("B={Electrical:30000"));
  assert.ok(!current.includes("TX-2048"));
  for (const name of ["expenses-integration.js", "unified-finance.js"]) {
    const client = readFileSync(new URL("../public/" + name, import.meta.url), "utf8");
    assert.ok(!client.includes("innerHTML")); assert.ok(!client.includes("SYNC_SECRET"));
  }
});
