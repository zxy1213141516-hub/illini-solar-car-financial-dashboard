/**
 * Phase 1: FICTIONAL TEST DATA ONLY.
 * Script Properties:
 * DASHBOARD_SYNC_URL      HTTPS URL ending /api/sync/expenses (after deployment approval)
 * DASHBOARD_SYNC_SECRET   same dedicated secret as server EXPENSES_SYNC_SECRET
 * DASHBOARD_JSON_FILE_ID  existing private dashboard-data.json file ID
 * DASHBOARD_SPREADSHEET_ID optional; leave unset for a spreadsheet-bound script
 *
 * Do not deploy as a public Apps Script web app. Keep Sheet / Drive file restricted.
 * Do not paste a secret into this code, spreadsheets, logs, or chat.
 * Run installEditSyncTriggers ONCE after saving this version. It creates
 * authorized edit/change triggers before removing this script's old export timer.
 */
function getExpenses() {
  const spreadsheet = dashboardSpreadsheet_();
  const sheet = spreadsheet.getSheetByName("Expenses");
  if (!sheet) throw new Error("Expenses sheet not found.");
  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(function (h) { return String(h).trim(); });
  const required = ["Date", "Description", "Amount", "Subteam", "Vehicle"];
  const allowed = required.concat(["Transaction ID", "Expense Category", "Financial Status"]);
  required.forEach(function (key) {
    if (headers.indexOf(key) < 0) throw new Error("Missing column: " + key);
  });
  if (new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length) {
    throw new Error("Duplicate column names.");
  }
  return data.slice(1)
    .filter(function (row) { return row.some(function (value) { return value !== ""; }); })
    .map(function (row) {
      const record = {};
      headers.forEach(function (header, index) {
        if (allowed.indexOf(header) < 0 || row[index] === "") return;
        const value = row[index];
        record[header] = value instanceof Date
          ? Utilities.formatDate(value, spreadsheet.getSpreadsheetTimeZone(), "yyyy-MM-dd")
          : value;
      });
      if (typeof record.Amount !== "number" || !Number.isFinite(record.Amount) ||
          record.Amount < 0 || Math.abs(record.Amount * 100 - Math.round(record.Amount * 100)) > 0.000001) {
        throw new Error("Amounts must be non-negative numeric USD cells with at most two decimals.");
      }
      return record;
    });
}

function exportDashboardData() {
  const lock = LockService.getScriptLock();
  // Queue overlapping edits rather than silently dropping the latest change.
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const endpoint = props.getProperty("DASHBOARD_SYNC_URL");
    const secret = props.getProperty("DASHBOARD_SYNC_SECRET");
    const fileId = props.getProperty("DASHBOARD_JSON_FILE_ID");
    if (!endpoint || !/^https:\/\/[^/?#]+\/api\/sync\/expenses$/.test(endpoint) ||
        !secret || secret.length < 43 || !fileId) {
      throw new Error("Configure the synchronization Script Properties first.");
    }
    const expenses = getExpenses();
    const totalCents = expenses.reduce(function (total, item) {
      return total + Math.round(item.Amount * 100);
    }, 0);
    const payload = {
      dataMode: "fictional-test",
      lastUpdated: new Date().toISOString(),
      totalExpenses: totalCents / 100,
      expenses: expenses,
    };
    const body = JSON.stringify(payload);
    if (Utilities.newBlob(body).getBytes().length > 256 * 1024) throw new Error("Dataset exceeds 256 KiB.");
    // Use the exact private file, never getFilesByName and never change sharing.
    const file = DriveApp.getFileById(fileId);
    if (file.getSharingAccess() !== DriveApp.Access.PRIVATE) {
      throw new Error("JSON file must use Restricted sharing. Check its parent folder too.");
    }
    file.setContent(JSON.stringify(payload, null, 2));

    const timestamp = String(Date.now());
    const requestId = Utilities.getUuid();
    const signature = Utilities.computeHmacSha256Signature(
      timestamp + "\n" + requestId + "\n" + body,
      secret, Utilities.Charset.UTF_8
    ).map(function (byte) { return ("0" + ((byte + 256) % 256).toString(16)).slice(-2); }).join("");
    const options = {
      method: "post",
      contentType: "application/json",
      payload: body,
      followRedirects: false,
      muteHttpExceptions: true,
      headers: {
        "X-Sync-Timestamp": timestamp,
        "X-Sync-Request-Id": requestId,
        "X-Sync-Signature": signature,
      },
    };
    // Reuse identical signed request for retries; never append rows on the server.
    for (let attempt = 0; attempt < 3; attempt++) {
      let response;
      try { response = UrlFetchApp.fetch(endpoint, options); }
      catch (error) {
        if (attempt === 2) throw new Error("Synchronization network failure. Check Apps Script Executions.");
        Utilities.sleep((attempt + 1) * 1000); continue;
      }
      const code = response.getResponseCode();
      if (code >= 200 && code < 300) {
        let result;
        try { result = JSON.parse(response.getContentText()); }
        catch (error) { throw new Error("Unexpected server response."); }
        if (result.ok !== true) throw new Error("Server did not confirm synchronization.");
        console.log("Fictional expense synchronization succeeded. Rows: " + expenses.length);
        return;
      }
      if ((code === 429 || code >= 500) && attempt < 2) {
        Utilities.sleep((attempt + 1) * 1000); continue;
      }
      throw new Error("Synchronization rejected (HTTP " + code + "). Check configuration and data validation.");
    }
  } finally { lock.releaseLock(); }
}

function testExpenses() {
  const expenses = getExpenses();
  const totalCents = expenses.reduce(function (total, item) { return total + Math.round(item.Amount * 100); }, 0);
  // Only log counts and totals, not records or credentials.
  console.log("Fictional test rows: " + expenses.length + "; total: $" + (totalCents / 100).toFixed(2));
}

function dashboardSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty("DASHBOARD_SPREADSHEET_ID");
  const spreadsheet = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error("Use a spreadsheet-bound script or set DASHBOARD_SPREADSHEET_ID.");
  return spreadsheet;
}

/**
 * Installable edit handler (deliberately NOT named onEdit, which would also
 * create a simple trigger that cannot access the authorized services).
 */
function syncExpensesAfterEdit(e) {
  if (!e || !e.range || !e.source || e.source.getId() !== dashboardSpreadsheet_().getId()) return;
  if (e.range.getSheet().getName() !== "Expenses") return;
  // Let a short burst of typing/pasting settle; the full current sheet is read.
  Utilities.sleep(1500);
  exportDashboardData();
}

function syncExpensesAfterStructureChange(e) {
  if (!e || !e.source || e.source.getId() !== dashboardSpreadsheet_().getId()) return;
  // Ordinary cell edits are handled above, so don't import each edit twice.
  // Structural events have no edited range: safely re-read Expenses as a whole.
  if (["INSERT_ROW", "REMOVE_ROW", "INSERT_COLUMN", "REMOVE_COLUMN",
       "INSERT_GRID", "REMOVE_GRID", "OTHER"].indexOf(e.changeType) < 0) return;
  Utilities.sleep(1500);
  exportDashboardData();
}

/**
 * Run manually once with the school account that owns the synchronization.
 * Re-running is safe: exactly one edit + one change trigger are kept for this
 * spreadsheet. Other functions' timers and other spreadsheets are untouched.
 */
function installEditSyncTriggers() {
  // Prove that source, private Drive file, permissions, and backend still work.
  // If this fails, no trigger is changed and the old timer remains.
  exportDashboardData();
  const spreadsheet = dashboardSpreadsheet_();
  const id = spreadsheet.getId();
  const desired = [
    { handler: "syncExpensesAfterEdit", event: ScriptApp.EventType.ON_EDIT },
    { handler: "syncExpensesAfterStructureChange", event: ScriptApp.EventType.ON_CHANGE },
  ];
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const before = ScriptApp.getProjectTriggers();
    const created = [];
    try {
      desired.forEach(function (spec) {
        const exists = before.some(function (trigger) {
          return trigger.getHandlerFunction() === spec.handler &&
            trigger.getEventType() === spec.event &&
            trigger.getTriggerSourceId() === id;
        });
        if (!exists) {
          const builder = ScriptApp.newTrigger(spec.handler).forSpreadsheet(spreadsheet);
          created.push(spec.event === ScriptApp.EventType.ON_EDIT
            ? builder.onEdit().create() : builder.onChange().create());
        }
      });
    } catch (error) {
      // Remove only newly created triggers; preserve the existing schedule.
      created.forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });
      throw new Error("Could not install edit triggers. Existing export timer was preserved.");
    }
    const current = ScriptApp.getProjectTriggers();
    desired.forEach(function (spec) {
      let kept = false;
      current.forEach(function (trigger) {
        if (trigger.getHandlerFunction() !== spec.handler ||
            trigger.getEventType() !== spec.event ||
            trigger.getTriggerSourceId() !== id) return;
        if (!kept) kept = true;
        else ScriptApp.deleteTrigger(trigger);
      });
    });
    // Only this known export function's clock triggers are obsolete.
    current.forEach(function (trigger) {
      if (trigger.getHandlerFunction() === "exportDashboardData" &&
          trigger.getTriggerSource() === ScriptApp.TriggerSource.CLOCK) {
        ScriptApp.deleteTrigger(trigger);
      }
    });
    console.log("Edit synchronization enabled. Expenses edits and row changes now trigger sync; previous export timer removed.");
  } finally { lock.releaseLock(); }
}
