// Server-only. Budgets use independent snapshots and the established sync key.
import {
  MAX_ROWS, InputError, exactKeys, cleanText, cents, digest,
  ingestDataset, readDataset, readExpenses,
} from "./expense-sync.mjs";

const json = body => Response.json(body, { headers: {
  "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff",
} });
const scope = row => JSON.stringify([row.subteam.toLowerCase(), row.vehicle.toLowerCase()]);
function date(value, name) {
  const text = cleanText(value, name, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(Date.parse(text + "T00:00:00Z")) ||
      new Date(text + "T00:00:00Z").toISOString().slice(0, 10) !== text) {
    throw new InputError(name + " must be a valid YYYY-MM-DD date.");
  }
  return text;
}
export async function normalizeBudgets(input, now = Date.now()) {
  exactKeys(input, ["dataMode", "lastUpdated", "totalBudget", "budgets"]);
  if (input.dataMode !== "fictional-test") throw new InputError("Only fictional-test data is accepted.");
  const stamp = input.lastUpdated;
  if (typeof stamp !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(stamp) ||
      !Number.isFinite(Date.parse(stamp)) ||
      new Date(stamp).toISOString() !== stamp.replace(/Z$/, stamp.includes(".") ? "Z" : ".000Z") ||
      Date.parse(stamp) > now + 300000) throw new InputError("Invalid or future lastUpdated.");
  if (!Array.isArray(input.budgets) || input.budgets.length > MAX_ROWS) {
    throw new InputError("budgets must contain at most 1000 records.");
  }
  const ids = new Set(), rows = [];
  for (const row of input.budgets) {
    exactKeys(row, ["Budget ID", "Start Date", "End Date", "Subteam", "Vehicle", "Budget Amount"]);
    const id = cleanText(row["Budget ID"], "Budget ID", 100);
    if (ids.has(id)) throw new InputError("Duplicate Budget ID.");
    ids.add(id);
    const record = {
      id, startDate: date(row["Start Date"], "Start Date"), endDate: date(row["End Date"], "End Date"),
      subteam: cleanText(row.Subteam, "Subteam", 80),
      vehicle: cleanText(row.Vehicle, "Vehicle", 80, false) || "Shared / Unassigned",
      amountCents: cents(row["Budget Amount"]), source: "Google Apps Script · fictional test",
    };
    if (record.endDate < record.startDate) throw new InputError("End Date must be on or after Start Date.");
    if (rows.some(existing => scope(existing) === scope(record) &&
        existing.startDate <= record.endDate && record.startDate <= existing.endDate)) {
      throw new InputError("Overlapping periods for the same subteam and vehicle would double-count spending.");
    }
    rows.push(record);
  }
  rows.sort((a, b) => a.id.localeCompare(b.id));
  const totalCents = rows.reduce((sum, row) => sum + row.amountCents, 0);
  if (!Number.isSafeInteger(totalCents) || cents(input.totalBudget) !== totalCents) {
    throw new InputError("totalBudget does not match the allocation rows.");
  }
  const payload = { dataMode: "fictional-test", currency: "USD", totalCents, budgets: rows };
  return { payload, contentHash: await digest(JSON.stringify(payload)),
    sourceUpdatedMs: Date.parse(stamp), sourceUpdatedAt: new Date(stamp).toISOString() };
}
const config = {
  dataset: "fictional-budgets-v1", snapshots: "budget_snapshots", receipts: "budget_sync_receipts",
  normalize: normalizeBudgets, rowsKey: "budgets", eventBased: true,
};
export const ingestBudgets = (request, env, now = Date.now()) => ingestDataset(request, env, config, now);

export function reconcileBudgets(budgets, expenses) {
  const matched = new Set();
  const allocations = budgets.map(budget => {
    const rows = expenses === null ? null : expenses.filter(row => scope(row) === scope(budget) &&
      row.date >= budget.startDate && row.date <= budget.endDate);
    rows?.forEach(row => matched.add(row.id));
    const sum = status => rows === null ? null : rows.filter(row => row.status === status)
      .reduce((n, row) => n + row.amountCents, 0);
    const unknownCount = rows?.filter(row => !["Paid", "Encumbered"].includes(row.status)).length ?? null;
    const complete = rows !== null && unknownCount === 0;
    const paidCents = sum("Paid"), encumberedCents = sum("Encumbered");
    return { ...budget, paidCents, encumberedCents,
      unclassifiedCents: sum("Not provided"), unclassifiedCount: unknownCount,
      recordedCents: rows === null ? null : rows.reduce((n, row) => n + row.amountCents, 0),
      transactionCount: rows?.length ?? null, complete,
      remainingCents: complete ? budget.amountCents - paidCents : null,
      availableAfterCommitmentsCents: complete ? budget.amountCents - paidCents - encumberedCents : null,
      utilization: complete && budget.amountCents > 0 ? paidCents / budget.amountCents : null,
    };
  });
  const unmatched = expenses?.filter(row => !matched.has(row.id)) ?? null;
  return { allocations, unmatchedCount: unmatched?.length ?? null,
    unmatchedCents: unmatched === null ? null : unmatched.reduce((n, row) => n + row.amountCents, 0) };
}
export async function readBudgets(request, env, user, now = Date.now()) {
  const response = await readDataset(request, env, user, config, now);
  if (!response.ok) return response;
  const budgetData = await response.json();
  if (budgetData.status === "awaiting-first-sync") return json(budgetData);
  // Both endpoints use the same explicit reader authorization. No public joins.
  const expenseResponse = await readExpenses(request, env, user, now);
  const expenseData = expenseResponse.ok ? await expenseResponse.json() : null;
  const expenses = expenseData?.lastSuccessfulSync ? expenseData.expenses : null;
  return json({ ...budgetData, ...reconcileBudgets(budgetData.budgets, expenses),
    expenseConnection: {
      available: expenses !== null, status: expenseData?.status || "unavailable",
      lastSuccessfulSync: expenseData?.lastSuccessfulSync || null,
      sourceUpdatedAt: expenseData?.sourceUpdatedAt || null,
    },
  });
}
