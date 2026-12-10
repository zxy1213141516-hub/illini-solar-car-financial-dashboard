/**
 * ADD THIS AS A NEW FILE NAMED Budgets.gs, AFTER THE WEBSITE UPDATE IS APPROVED
 * AND DEPLOYED. Keep the working Expenses script and its trigger unchanged.
 * Uses the existing DASHBOARD_SYNC_URL and DASHBOARD_SYNC_SECRET properties.
 * Do not deploy Apps Script as a public web app. Fictional test data only.
 */
function getBudgets() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("DASHBOARD_SPREADSHEET_ID");
  const spreadsheet = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error("Open Apps Script from the source spreadsheet.");
  const sheet = spreadsheet.getSheetByName("Budgets");
  if (!sheet) throw new Error("Budgets sheet not found.");
  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(function (value) { return String(value).trim(); });
  const fields = ["Budget ID", "Start Date", "End Date", "Subteam", "Vehicle", "Budget Amount"];
  if (new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length) {
    throw new Error("Duplicate budget column names.");
  }
  fields.forEach(function (field) {
    if (headers.indexOf(field) < 0) throw new Error("Missing budget column: " + field);
  });
  return data.slice(1).filter(function (row) {
    return fields.some(function (field) { return row[headers.indexOf(field)] !== ""; });
  }).map(function (row) {
    const record = {};
    fields.forEach(function (field) {
      const value = row[headers.indexOf(field)];
      if (field === "Vehicle" && value === "") return;
      record[field] = value instanceof Date
        ? Utilities.formatDate(value, spreadsheet.getSpreadsheetTimeZone(), "yyyy-MM-dd") : value;
    });
    const amount = record["Budget Amount"];
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 ||
        Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
      throw new Error("Budget Amount must be a non-negative numeric USD cell with at most two decimals.");
    }
    return record;
  });
}

function exportBudgets() {
  // Independent of the existing Expenses script's lock. One school account
  // owns the budget triggers; do not install duplicate triggers as other users.
  const lock = LockService.getUserLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const expenseUrl = props.getProperty("DASHBOARD_SYNC_URL");
    const secret = props.getProperty("DASHBOARD_SYNC_SECRET");
    if (!expenseUrl || !/^https:\/\/[^/?#]+\/api\/sync\/expenses$/.test(expenseUrl) ||
        !secret || secret.length < 43) throw new Error("Existing synchronization properties are missing.");
    const endpoint = expenseUrl.replace(/\/expenses$/, "/budgets");
    const budgets = getBudgets();
    const total = budgets.reduce(function (sum, row) { return sum + Math.round(row["Budget Amount"] * 100); }, 0);
    const body = JSON.stringify({ dataMode: "fictional-test", lastUpdated: new Date().toISOString(),
      totalBudget: total / 100, budgets: budgets });
    if (budgets.length > 1000 || Utilities.newBlob(body).getBytes().length > 256 * 1024) {
      throw new Error("Budget data exceeds the row or size limit.");
    }
    const timestamp = String(Date.now()), requestId = Utilities.getUuid();
    const signature = Utilities.computeHmacSha256Signature(timestamp + "\n" + requestId + "\n" + body,
      secret, Utilities.Charset.UTF_8).map(function (byte) {
        return ("0" + ((byte + 256) % 256).toString(16)).slice(-2);
      }).join("");
    const options = { method: "post", contentType: "application/json", payload: body,
      followRedirects: false, muteHttpExceptions: true,
      headers: { "X-Sync-Timestamp": timestamp, "X-Sync-Request-Id": requestId, "X-Sync-Signature": signature } };
    for (let attempt = 0; attempt < 3; attempt++) {
      let response;
      try { response = UrlFetchApp.fetch(endpoint, options); }
      catch (error) {
        if (attempt === 2) throw new Error("Budget synchronization network failure. Check Executions.");
        Utilities.sleep((attempt + 1) * 1000); continue;
      }
      const code = response.getResponseCode();
      if (code >= 200 && code < 300) {
        let result;
        try { result = JSON.parse(response.getContentText()); } catch (error) { throw new Error("Unexpected server response."); }
        if (result.ok !== true) throw new Error("Server did not confirm budget synchronization.");
        console.log("Fictional budget synchronization succeeded. Rows: " + budgets.length);
        return;
      }
      if ((code === 429 || code >= 500) && attempt < 2) { Utilities.sleep((attempt + 1) * 1000); continue; }
      throw new Error("Budget synchronization rejected (HTTP " + code + "). Check the Budgets fields and date ranges.");
    }
  } finally { lock.releaseLock(); }
}

// Optional separate On change trigger handles deleting/inserting whole rows.
// A normal cell edit is already handled by the exportBudgets On edit trigger.
function syncBudgetStructureChanges(e) {
  if (!e || ["INSERT_ROW", "REMOVE_ROW", "INSERT_COLUMN", "REMOVE_COLUMN", "INSERT_GRID", "REMOVE_GRID", "OTHER"]
      .indexOf(e.changeType) < 0) return;
  exportBudgets();
}
