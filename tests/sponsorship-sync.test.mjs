import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { normalizeSponsorships, ingestSponsorships, readSponsorships } from "../server/sponsorship-sync.mjs";
import { ingestExpenses, readExpenses, signatureFor, MAX_BYTES } from "../server/expense-sync.mjs";
import { D1 } from "./helpers/d1.mjs";
import { fixture, now } from "./helpers/sponsorship-fixture.mjs";
const environment = () => ({ DB: new D1(), EXPENSES_SYNC_SECRET: randomBytes(32).toString("base64url"), EXPENSES_READER_IDS: "approved" });
async function signed(env, payload, options = {}) {
  const body = options.raw ?? JSON.stringify(payload), timestamp = String(options.now ?? now), id = options.id ?? randomUUID();
  const signature = await signatureFor(options.secret ?? env.EXPENSES_SYNC_SECRET, timestamp, id, body);
  return new Request("https://dashboard.test/api/sync/sponsorship", { method: "POST", body,
    headers: { "Content-Type": "application/json", "X-Sync-Timestamp": timestamp, "X-Sync-Request-Id": id, "X-Sync-Signature": signature } });
}
const get = () => new Request("https://dashboard.test/api/sponsorship"), user = { userId: "approved" };
test("four sponsorship groups stay separate and reorder leaves hash unchanged", async () => {
  const f = fixture(), a = await normalizeSponsorships(f, now);
  assert.deepEqual(a.payload.totals, { receivedCashCents: 500000, pendingCashCents: 300000,
    receivedInKindCents: 150000, pendingInKindCents: 80000 });
  assert.equal(a.payload.totalCents, undefined); assert.equal(a.payload.sponsorships.length, 4);
  assert.equal(a.payload.sponsorships[1].receivedDate, null);
  f.sponsorships.reverse(); assert.equal((await normalizeSponsorships(f, now)).contentHash, a.contentHash);
});
test("required IDs, allowed types/statuses, numeric amounts and explicit test marker fail closed", async () => {
  const changes = [f => f.dataMode = "real", f => delete f.dataMode, f => f.bankAccount = "private",
    f => f.sponsorships[0].Status = "", f => f.sponsorships[0].Status = "Paid", f => f.sponsorships[0].Type = "Stock",
    f => f.sponsorships[0].Amount = "5000", f => f.sponsorships[0].Amount = -1, f => f.sponsorships[0].Amount = 1.001,
    f => f.sponsorships[0].Amount = 1000001, f => f.sponsorships[0].Sponsor = "", f => f.sponsorships[0]["Sponsorship ID"] = "",
    f => f.sponsorships[1]["Sponsorship ID"] = "TEST-S001", f => f.sponsorships[0].API_KEY = "no",
    f => f.lastUpdated = "2026-02-30T00:00:00Z", f => f.lastUpdated = new Date(now + 400000).toISOString(),
    f => f.sponsorships = Array.from({ length: 1001 }, () => f.sponsorships[0]),
  ];
  for (const change of changes) { const f = fixture(); change(f); await assert.rejects(() => normalizeSponsorships(f, now)); }
});
test("received date is required only for Received, is real, ordered, and not in future", async () => {
  const changes = [f => delete f.sponsorships[0]["Received Date"], f => f.sponsorships[0]["Received Date"] = "2026-02-30",
    f => f.sponsorships[1]["Received Date"] = "2026-10-11", f => f.sponsorships[0]["Received Date"] = "2026-09-30",
    f => f.sponsorships[0]["Received Date"] = "2026-10-24", f => f.sponsorships[0]["Commitment Date"] = "2026-10-24",
  ];
  for (const change of changes) { const f = fixture(); change(f); await assert.rejects(() => normalizeSponsorships(f, now)); }
});
test("same sponsor can have multiple distinct contribution IDs; zero differs from no snapshot", async () => {
  const f = fixture(); f.sponsorships[1].Sponsor = f.sponsorships[0].Sponsor; f.sponsorships[0].Amount = 0;
  assert.equal((await normalizeSponsorships(f, now)).payload.totals.receivedCashCents, 0);
  const env = environment(); assert.equal((await (await readSponsorships(get(), env, user, now)).json()).status, "awaiting-first-sync");
  f.sponsorships = []; await ingestSponsorships(await signed(env, f), env, now);
  const saved = await (await readSponsorships(get(), env, user, now)).json();
  assert.equal(saved.status, "connected"); assert.equal(saved.totals.receivedCashCents, 0);
});
test("signed import persists and retry is idempotent, private and readable only by approved identity", async () => {
  const env = environment(), req = await signed(env, fixture());
  assert.equal((await ingestSponsorships(req.clone(), env, now)).status, 200);
  assert.equal((await (await ingestSponsorships(req.clone(), env, now)).json()).duplicate, true);
  assert.equal((await readSponsorships(get(), env, null, now)).status, 401);
  assert.equal((await readSponsorships(get(), env, { userId: "other" }, now)).status, 403);
  const response = await readSponsorships(get(), env, user, now);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store"); assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal((await response.json()).totals.receivedCashCents, 500000);
  assert.equal((await (await readSponsorships(get(), env, user, now + 86400000)).json()).status, "connected");
  const emailEnv = { ...env, EXPENSES_READER_IDS: "", EXPENSES_READER_EMAILS: "approved@example.test" };
  assert.equal((await readSponsorships(get(), emailEnv, { userId: "scoped", email: "APPROVED@example.test" }, now)).status, 200);
  const spoof = new Request("https://dashboard.test/api/sponsorship?email=approved@example.test");
  assert.equal((await readSponsorships(spoof, emailEnv, { userId: "other", email: "other@example.test" }, now)).status, 403);
});
test("updating Pending to Received moves cash once; deletion and correction replace only sponsorship", async () => {
  const env = environment();
  const expenses = { dataMode: "fictional-test", lastUpdated: new Date(now).toISOString(), totalExpenses: 1,
    expenses: [{ Date: "2026-10-01", Description: "Fictional expense", Amount: 1, Subteam: "Electrical", Vehicle: "Argo" }] };
  await ingestExpenses(await signed(env, expenses), env, now);
  await ingestSponsorships(await signed(env, fixture()), env, now);
  const next = fixture(); next.lastUpdated = new Date(now + 1000).toISOString();
  next.sponsorships[1].Status = "Received"; next.sponsorships[1]["Received Date"] = "2026-10-23"; next.sponsorships.pop();
  const req = await signed(env, next, { now: now + 1000 });
  assert.equal((await ingestSponsorships(req.clone(), env, now + 1000)).status, 200);
  await ingestSponsorships(req.clone(), env, now + 1000);
  const saved = await (await readSponsorships(get(), env, user, now + 1000)).json();
  assert.equal(saved.sponsorships.length, 3); assert.equal(saved.totals.receivedCashCents, 800000);
  assert.equal(saved.totals.pendingCashCents, 0); assert.equal(saved.totals.pendingInKindCents, 0);
  assert.equal((await (await readExpenses(get(), env, user, now)).json()).totalCents, 100);
  assert.equal(env.DB.sql.prepare("SELECT count(*) AS n FROM sponsorship_snapshots").get().n, 1);
});
test("stale, conflicting or reused requests, bad signatures and oversized payloads cannot overwrite", async () => {
  const env = environment(), id = randomUUID(); await ingestSponsorships(await signed(env, fixture(), { id }), env, now);
  const old = fixture(); old.lastUpdated = new Date(now - 1000).toISOString();
  assert.equal((await ingestSponsorships(await signed(env, old), env, now)).status, 409);
  const conflict = fixture(); conflict.sponsorships[0].Amount++;
  assert.equal((await ingestSponsorships(await signed(env, conflict), env, now)).status, 409);
  conflict.lastUpdated = new Date(now + 1000).toISOString();
  assert.equal((await ingestSponsorships(await signed(env, conflict, { id }), env, now)).status, 409);
  assert.equal((await ingestSponsorships(await signed(env, fixture(), { secret: "wrong" }), env, now)).status, 401);
  assert.equal((await ingestSponsorships(await signed(env, fixture(), { now: now - 400000 }), env, now)).status, 401);
  assert.equal((await ingestSponsorships(await signed(env, null, { raw: "x".repeat(MAX_BYTES + 1) }), env, now)).status, 413);
  assert.equal((await (await readSponsorships(get(), env, user, now)).json()).totals.receivedCashCents, 500000);
});
test("invalid rows and storage failure preserve the last successful snapshot", async () => {
  const env = environment(); await ingestSponsorships(await signed(env, fixture()), env, now);
  const bad = fixture(); bad.sponsorships[0].Amount = -1;
  assert.equal((await ingestSponsorships(await signed(env, bad), env, now)).status, 400);
  const next = fixture(); next.lastUpdated = new Date(now + 1000).toISOString();
  const batch = env.DB.batch; env.DB.batch = async () => { throw Error("storage unavailable"); };
  assert.equal((await ingestSponsorships(await signed(env, next), env, now + 1000)).status, 503); env.DB.batch = batch;
  assert.equal((await (await readSponsorships(get(), env, user, now)).json()).lastSuccessfulSync, new Date(now).toISOString());
});
