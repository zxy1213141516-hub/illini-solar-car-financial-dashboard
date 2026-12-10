import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { normalizeSponsorships } from "../server/sponsorship-sync.mjs";
import { fields, sheetRows } from "./helpers/sponsorship-fixture.mjs";
import { signatureFor } from "../server/expense-sync.mjs";
function setup({ amount = 4000, responseCodes = [200], missingSheet = false, secretMissing = false } = {}) {
  const secret = randomBytes(32).toString("base64url"), calls = [], logs = [];
  const rows = [fields.slice(), ...sheetRows()];
  rows[1][4] = amount;
  rows[1][5] = new Date("2026-10-01T05:00:00Z");
  const sheet = { getDataRange: () => ({ getValues: () => rows }) };
  const spreadsheet = { getSheetByName: name => !missingSheet && name === "Sponsorship" ? sheet : null, getSpreadsheetTimeZone: () => "America/Chicago" };
  const props = { DASHBOARD_SYNC_URL: "https://dashboard.test/api/sync/expenses", DASHBOARD_SYNC_SECRET: secretMissing ? "" : secret };
  const ctx = vm.createContext({ console: { log: value => logs.push(value) }, Date,
    PropertiesService: { getScriptProperties: () => ({ getProperty: key => props[key] || null }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet, openById: () => spreadsheet },
    LockService: { getUserLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { Charset: { UTF_8: "utf8" }, sleep() {}, getUuid: () => randomUUID(),
      formatDate: (value, timezone, format) => { assert.equal(timezone, "America/Chicago"); assert.equal(format, "yyyy-MM-dd"); return value.toISOString().slice(0, 10); },
      newBlob: value => ({ getBytes: () => [...Buffer.from(value)] }),
      computeHmacSha256Signature: (value, key) => [...createHmac("sha256", key).update(value).digest()].map(x => x > 127 ? x - 256 : x) },
    UrlFetchApp: { fetch: (url, options) => {
      calls.push({ url, options }); const code = responseCodes.shift() || 200;
      return { getResponseCode: () => code, getContentText: () => JSON.stringify({ ok: true }) };
    } },
  });
  vm.runInContext(readFileSync(new URL("../google-apps-script/Sponsorship.gs", import.meta.url), "utf8"), ctx);
  return { ctx, calls, logs, secret, rows };
}
test("standalone sponsorship script reads typed sheet fields and signs the exact backend contract", async () => {
  const h = setup(); h.ctx.exportSponsorships(); assert.equal(h.calls.length, 1);
  const { url, options } = h.calls[0]; assert.equal(url, "https://dashboard.test/api/sync/sponsorship");
  const payload = JSON.parse(options.payload), normalized = await normalizeSponsorships(payload);
  assert.equal(normalized.payload.totals.receivedCashCents, 400000);
  assert.equal(normalized.payload.sponsorships[0].commitmentDate, "2026-10-01");
  assert.equal(normalized.payload.sponsorships[1].receivedDate, null);
  assert.equal(options.headers["X-Sync-Signature"], await signatureFor(h.secret,
    options.headers["X-Sync-Timestamp"], options.headers["X-Sync-Request-Id"], options.payload));
  assert.equal(options.followRedirects, false); assert.ok(!h.logs.join().includes(h.secret));
  assert.match(h.logs.join(), /succeeded. Rows: 4/);
});
test("retry preserves signed body/id and auth failures are not retried", () => {
  const h = setup({ responseCodes: [503, 429, 200] }); h.ctx.exportSponsorships(); assert.equal(h.calls.length, 3);
  assert.ok(h.calls.every(call => call.options === h.calls[0].options));
  const denied = setup({ responseCodes: [401] }); assert.throws(() => denied.ctx.exportSponsorships(), /401/); assert.equal(denied.calls.length, 1);
});
test("bad amounts, missing sheet/property and duplicate headers fail before network access", () => {
  for (const options of [{ amount: "4000" }, { amount: -1 }, { amount: 1.001 }, { missingSheet: true }, { secretMissing: true }]) {
    const h = setup(options); assert.throws(() => h.ctx.exportSponsorships()); assert.equal(h.calls.length, 0);
  }
  const h = setup(); h.rows[0][2] = "Sponsor"; assert.throws(() => h.ctx.exportSponsorships(), /Duplicate/);
});
test("sponsorship structural handler ignores edits and formatting, catches deletion without replacing expense handlers", () => {
  const h = setup(); let exports = 0; h.ctx.exportSponsorships = () => exports++;
  h.ctx.syncSponsorshipStructureChanges(); h.ctx.syncSponsorshipStructureChanges({ changeType: "EDIT" });
  h.ctx.syncSponsorshipStructureChanges({ changeType: "FORMAT" }); assert.equal(exports, 0);
  h.ctx.syncSponsorshipStructureChanges({ changeType: "REMOVE_ROW" }); assert.equal(exports, 1);
  assert.equal(h.ctx.exportDashboardData, undefined); assert.equal(h.ctx.getExpenses, undefined);
});
test("distributed script files have no duplicate function names; working expense and budget scripts are unchanged", () => {
  const files = ["Code.gs", "Budgets.gs", "Sponsorship.gs"];
  const names = files.flatMap(name => [...readFileSync(new URL("../google-apps-script/" + name, import.meta.url), "utf8")
    .matchAll(/^function\s+([A-Za-z0-9_]+)\s*\(/gm)].map(match => match[1]));
  assert.equal(names.length, new Set(names).size);
  for (const name of files.slice(0, 2)) {
    assert.equal(readFileSync(new URL("../google-apps-script/" + name, import.meta.url), "utf8"),
      readFileSync(new URL("./fixtures/history-baselines/" + name, import.meta.url), "utf8"));
  }
});
