import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
function setup({ triggers = [], creationFailsAt = 0, exportFails = false } = {}) {
  const events = { ON_EDIT: "ON_EDIT", ON_CHANGE: "ON_CHANGE" };
  let calls = 0, creates = 0;
  const spreadsheet = { getId: () => "this-sheet" };
  const makeTrigger = (handler, event, sourceId = "this-sheet", source = "SPREADSHEETS") => ({
    getHandlerFunction: () => handler, getEventType: () => event,
    getTriggerSourceId: () => sourceId, getTriggerSource: () => source,
  });
  const stored = triggers.map(t => makeTrigger(...t));
  const ctx = vm.createContext({
    console: { log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { sleep() {} },
    ScriptApp: {
      EventType: events, TriggerSource: { CLOCK: "CLOCK" },
      getProjectTriggers: () => stored.slice(),
      deleteTrigger: t => stored.splice(stored.indexOf(t), 1),
      newTrigger: handler => {
        let event;
        const builder = {
          forSpreadsheet: () => builder,
          onEdit: () => { event = events.ON_EDIT; return builder; },
          onChange: () => { event = events.ON_CHANGE; return builder; },
          create: () => {
            creates++;
            if (creates === creationFailsAt) throw Error("No permission");
            const t = makeTrigger(handler, event); stored.push(t); return t;
          },
        };
        return builder;
      },
    },
  });
  vm.runInContext(readFileSync(new URL("../google-apps-script/Code.gs", import.meta.url), "utf8"), ctx);
  ctx.exportDashboardData = () => { if (exportFails) throw Error("Sync failed"); calls++; };
  const event = (sheet = "Expenses", changeType, source = "this-sheet") => ({
    source: { getId: () => source }, range: { getSheet: () => ({ getName: () => sheet }) }, changeType,
  });
  return { ctx, stored, event, get calls() { return calls; } };
}
test("installs edit/change, removes only export clock, and is idempotent", () => {
  const s = setup({ triggers: [
    ["exportDashboardData", "CLOCK", null, "CLOCK"],
    ["unrelatedReminder", "CLOCK", null, "CLOCK"],
    ["syncExpensesAfterEdit", "ON_EDIT", "different-sheet"],
  ] });
  s.ctx.installEditSyncTriggers(); s.ctx.installEditSyncTriggers();
  assert.equal(s.stored.length, 4);
  assert.ok(s.stored.some(t => t.getHandlerFunction() === "unrelatedReminder"));
  assert.equal(s.stored.filter(t => t.getTriggerSourceId() === "this-sheet" && t.getHandlerFunction() === "syncExpensesAfterEdit").length, 1);
  assert.equal(s.stored.filter(t => t.getHandlerFunction() === "syncExpensesAfterStructureChange").length, 1);
});
test("failed export never removes the timer or creates triggers", () => {
  const s = setup({ exportFails: true, triggers: [["exportDashboardData", "CLOCK", null, "CLOCK"]] });
  assert.throws(() => s.ctx.installEditSyncTriggers());
  assert.equal(s.stored.length, 1); assert.equal(s.stored[0].getHandlerFunction(), "exportDashboardData");
});
test("failed trigger creation rolls back newly created triggers and keeps timer", () => {
  const s = setup({ creationFailsAt: 2, triggers: [["exportDashboardData", "CLOCK", null, "CLOCK"]] });
  assert.throws(() => s.ctx.installEditSyncTriggers(), /preserved/);
  assert.equal(s.stored.length, 1); assert.equal(s.stored[0].getHandlerFunction(), "exportDashboardData");
});
test("edit handler ignores other sheets, other files and manual invocation", () => {
  const s = setup();
  s.ctx.syncExpensesAfterEdit(); s.ctx.syncExpensesAfterEdit(s.event("Budgets"));
  s.ctx.syncExpensesAfterEdit(s.event("Expenses", undefined, "different-sheet"));
  assert.equal(s.calls, 0);
  s.ctx.syncExpensesAfterEdit(s.event()); assert.equal(s.calls, 1);
});
test("structure handler catches row deletion and excludes normal edit/format events", () => {
  const s = setup();
  s.ctx.syncExpensesAfterStructureChange(s.event("Expenses", "EDIT"));
  s.ctx.syncExpensesAfterStructureChange(s.event("Expenses", "FORMAT"));
  s.ctx.syncExpensesAfterStructureChange(); assert.equal(s.calls, 0);
  s.ctx.syncExpensesAfterStructureChange(s.event("Expenses", "REMOVE_ROW"));
  assert.equal(s.calls, 1);
});
