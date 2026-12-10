import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { normalizeBudgets } from "../server/budget-sync.mjs";
import { signatureFor } from "../server/expense-sync.mjs";
function setup({ amount = 4000, responseCodes = [200], missingSheet = false, secretMissing = false } = {}) {
  const secret = randomBytes(32).toString("base64url"), calls = [], logs = [];
  const header = ["Budget ID", "Start Date", "End Date", "Subteam", "Vehicle", "Budget Amount"];
  const rows = [header, ["TEST-B001", new Date("2026-01-01T06:00:00Z"), new Date("2026-12-31T06:00:00Z"), "Electrical", "Argo", amount]];
  const sheet = { getDataRange: () => ({ getValues: () => rows }) };
  const spreadsheet = { getSheetByName: name => !missingSheet && name === "Budgets" ? sheet : null, getSpreadsheetTimeZone: () => "America/Chicago" };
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
  vm.runInContext(readFileSync(new URL("../google-apps-script/Budgets.gs", import.meta.url), "utf8"), ctx);
  return { ctx, calls, logs, secret, rows };
}
test("new standalone budget script reads typed sheet fields and signs the exact backend contract", async () => {
  const h = setup(); h.ctx.exportBudgets(); assert.equal(h.calls.length, 1);
  const { url, options } = h.calls[0]; assert.equal(url, "https://dashboard.test/api/sync/budgets");
  const payload = JSON.parse(options.payload), normalized = await normalizeBudgets(payload);
  assert.equal(normalized.payload.totalCents, 400000); assert.equal(normalized.payload.budgets[0].startDate, "2026-01-01");
  assert.equal(options.headers["X-Sync-Signature"], await signatureFor(h.secret,
    options.headers["X-Sync-Timestamp"], options.headers["X-Sync-Request-Id"], options.payload));
  assert.equal(options.followRedirects, false); assert.ok(!h.logs.join().includes(h.secret));
  assert.match(h.logs.join(), /succeeded. Rows: 1/);
});
test("retry preserves signed body/id and auth failures are not retried", () => {
  const h = setup({ responseCodes: [503, 429, 200] }); h.ctx.exportBudgets(); assert.equal(h.calls.length, 3);
  assert.ok(h.calls.every(call => call.options === h.calls[0].options));
  const denied = setup({ responseCodes: [401] }); assert.throws(() => denied.ctx.exportBudgets(), /401/); assert.equal(denied.calls.length, 1);
});
test("bad amounts, missing sheet/property and duplicate headers fail before network access", () => {
  for (const options of [{ amount: "4000" }, { amount: -1 }, { amount: 1.001 }, { missingSheet: true }, { secretMissing: true }]) {
    const h = setup(options); assert.throws(() => h.ctx.exportBudgets()); assert.equal(h.calls.length, 0);
  }
  const h = setup(); h.rows[0][2] = "Start Date"; assert.throws(() => h.ctx.exportBudgets(), /Duplicate/);
});
test("budget structural handler ignores edits and formatting, catches deletion without replacing expense handlers", () => {
  const h = setup(); let exports = 0; h.ctx.exportBudgets = () => exports++;
  h.ctx.syncBudgetStructureChanges(); h.ctx.syncBudgetStructureChanges({ changeType: "EDIT" });
  h.ctx.syncBudgetStructureChanges({ changeType: "FORMAT" }); assert.equal(exports, 0);
  h.ctx.syncBudgetStructureChanges({ changeType: "REMOVE_ROW" }); assert.equal(exports, 1);
  assert.equal(h.ctx.exportDashboardData, undefined); assert.equal(h.ctx.getExpenses, undefined);
});
