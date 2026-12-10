// Server-only; separate snapshots, established producer key and reader policy.
import { MAX_ROWS, InputError, exactKeys, cleanText, cents, digest,
  ingestDataset, readDataset } from "./expense-sync.mjs";

export function summarizeSponsorships(rows) {
  const totals = { receivedCashCents: 0, pendingCashCents: 0, receivedInKindCents: 0, pendingInKindCents: 0 };
  for (const row of rows) {
    const key = (row.status === "Received" ? "received" : "pending") +
      (row.type === "Cash" ? "CashCents" : "InKindCents");
    totals[key] += row.amountCents;
  }
  return totals;
}
function calendarDate(value, field) {
  const text = cleanText(value, field, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(Date.parse(text + "T00:00:00Z")) ||
      new Date(text + "T00:00:00Z").toISOString().slice(0, 10) !== text) {
    throw new InputError(field + " must be a valid YYYY-MM-DD date.");
  }
  return text;
}
export async function normalizeSponsorships(input, now = Date.now()) {
  exactKeys(input, ["dataMode", "lastUpdated", "sponsorships"]);
  if (input.dataMode !== "fictional-test") throw new InputError("Only fictional-test data is accepted.");
  const stamp = input.lastUpdated;
  if (typeof stamp !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(stamp) ||
      !Number.isFinite(Date.parse(stamp)) || Date.parse(stamp) > now + 300000 ||
      new Date(stamp).toISOString() !== stamp.replace(/Z$/, stamp.includes(".") ? "Z" : ".000Z")) {
    throw new InputError("Invalid or future lastUpdated.");
  }
  if (!Array.isArray(input.sponsorships) || input.sponsorships.length > MAX_ROWS) {
    throw new InputError("sponsorships must contain at most 1000 records.");
  }
  const rows = [], ids = new Set();
  for (const row of input.sponsorships) {
    exactKeys(row, ["Sponsorship ID", "Sponsor", "Type", "Status", "Amount", "Commitment Date", "Received Date", "Description"]);
    const id = cleanText(row["Sponsorship ID"], "Sponsorship ID", 100);
    if (ids.has(id)) throw new InputError("Duplicate Sponsorship ID.");
    ids.add(id);
    const type = cleanText(row.Type, "Type", 20), status = cleanText(row.Status, "Status", 20);
    if (!["Cash", "In-kind"].includes(type)) throw new InputError("Type must be Cash or In-kind.");
    if (!["Received", "Pending"].includes(status)) throw new InputError("Status must be Received or Pending.");
    const commitmentDate = calendarDate(row["Commitment Date"], "Commitment Date");
    const receivedDate = row["Received Date"] === undefined || row["Received Date"] === ""
      ? null : calendarDate(row["Received Date"], "Received Date");
    if (status === "Received" && !receivedDate) throw new InputError("Received contributions require a Received Date.");
    if (status === "Pending" && receivedDate) throw new InputError("Pending contributions must leave Received Date blank.");
    if (commitmentDate > stamp.slice(0, 10) || receivedDate && (receivedDate < commitmentDate || receivedDate > stamp.slice(0, 10))) {
      throw new InputError("Contribution dates cannot be future dates; Received Date must be on or after Commitment Date.");
    }
    rows.push({ id, sponsor: cleanText(row.Sponsor, "Sponsor", 120), type, status,
      amountCents: cents(row.Amount), commitmentDate, receivedDate,
      description: cleanText(row.Description, "Description", 300, false) || "",
      source: "Google Apps Script · fictional test" });
  }
  rows.sort((a, b) => a.id.localeCompare(b.id));
  const totals = summarizeSponsorships(rows);
  if (Object.values(totals).some(amount => !Number.isSafeInteger(amount) || amount > 100000000)) {
    throw new InputError("Each contribution group must total at most $1,000,000.");
  }
  // Deliberately no mixed cash-plus-in-kind totalCents: these are different measures.
  const payload = { dataMode: "fictional-test", currency: "USD", sponsorships: rows, totals };
  return { payload, contentHash: await digest(JSON.stringify(payload)),
    sourceUpdatedMs: Date.parse(stamp), sourceUpdatedAt: new Date(stamp).toISOString() };
}
const config = { dataset: "fictional-sponsorships-v1", snapshots: "sponsorship_snapshots",
  receipts: "sponsorship_sync_receipts", normalize: normalizeSponsorships, rowsKey: "sponsorships", eventBased: true };
export const ingestSponsorships = (request, env, now = Date.now()) => ingestDataset(request, env, config, now);
export const readSponsorships = (request, env, user, now = Date.now()) => readDataset(request, env, user, config, now);
