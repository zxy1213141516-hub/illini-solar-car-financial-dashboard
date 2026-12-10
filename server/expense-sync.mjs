// Server-only module. Never import from the browser bundle.
export const DATASET = "fictional-expenses-v1";
export const MAX_BYTES = 256 * 1024;
export const MAX_ROWS = 1000;
const WINDOW_MS = 5 * 60 * 1000;
const encoder = new TextEncoder();
export class InputError extends Error {}
const json = (body, status = 200) => Response.json(body, {
  status,
  headers: {
    "Cache-Control": "private, no-store",
    "Vary": "Cookie",
    "X-Content-Type-Options": "nosniff",
  },
});
const problem = (message, status) => json({ error: message }, status);
const hex = bytes => [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
export const digest = async text => hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
export async function signatureFor(secret, timestamp, requestId, rawBody) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key,
    encoder.encode(timestamp + "\n" + requestId + "\n" + rawBody)));
}
async function verify(secret, timestamp, requestId, body, signature) {
  if (!/^[a-f0-9]{64}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(signature.match(/../g), x => parseInt(x, 16));
  return crypto.subtle.verify("HMAC", key, bytes,
    encoder.encode(timestamp + "\n" + requestId + "\n" + body));
}
export function exactKeys(object, allowed) {
  if (!object || typeof object !== "object" || Array.isArray(object) ||
      Object.keys(object).some(k => !allowed.includes(k))) {
    throw new InputError("Unexpected fields or invalid object structure.");
  }
}
export function cleanText(value, name, max, required = true) {
  if (value === undefined && !required) return null;
  if (typeof value !== "string" || value.trim().length > max ||
      (required && !value.trim()) || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new InputError("Invalid " + name + ".");
  }
  return value.trim() || null;
}
export function cents(value) {
  if (typeof value !== "number" || !Number.isFinite(value) ||
      value < 0 || value > 1000000 ||
      Math.abs(value * 100 - Math.round(value * 100)) > 0.000001) {
    throw new InputError("Amounts must be non-negative numbers in USD, with at most two decimals.");
  }
  return Math.round(value * 100);
}
export async function normalizePayload(input, now = Date.now()) {
  exactKeys(input, ["dataMode", "lastUpdated", "totalExpenses", "expenses"]);
  if (input.dataMode !== "fictional-test") throw new InputError("Only explicitly marked fictional-test data is accepted.");
  if (typeof input.lastUpdated !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(input.lastUpdated)) {
    throw new InputError("lastUpdated must be a UTC ISO timestamp.");
  }
  const sourceUpdatedMs = Date.parse(input.lastUpdated);
  if (!Number.isFinite(sourceUpdatedMs) ||
      new Date(sourceUpdatedMs).toISOString() !== input.lastUpdated.replace(/Z$/, input.lastUpdated.includes(".") ? "Z" : ".000Z") ||
      sourceUpdatedMs > now + WINDOW_MS) {
    throw new InputError("Invalid or future lastUpdated.");
  }
  if (!Array.isArray(input.expenses) || input.expenses.length > MAX_ROWS) {
    throw new InputError("expenses must contain at most 1000 records.");
  }
  const ids = new Set(), rows = [];
  for (const row of input.expenses) {
    exactKeys(row, ["Transaction ID", "Date", "Description", "Amount", "Subteam",
      "Vehicle", "Expense Category", "Financial Status"]);
    const date = cleanText(row.Date, "Date", 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        new Date(date + "T00:00:00Z").toISOString().slice(0, 10) !== date) {
      throw new InputError("Date must be a valid YYYY-MM-DD date.");
    }
    const status = cleanText(row["Financial Status"], "Financial Status", 30, false) || "Not provided";
    if (!["Paid", "Encumbered", "Not provided"].includes(status)) throw new InputError("Unsupported Financial Status.");
    const record = {
      date,
      description: cleanText(row.Description, "Description", 200),
      amountCents: cents(row.Amount),
      subteam: cleanText(row.Subteam, "Subteam", 80),
      vehicle: cleanText(row.Vehicle, "Vehicle", 80, false) || "Shared / Unassigned",
      category: cleanText(row["Expense Category"], "Expense Category", 80, false) || "Uncategorized",
      status,
      source: "Google Apps Script · fictional test",
    };
    const id = row["Transaction ID"] === undefined || row["Transaction ID"] === ""
      ? "TEST-" + (await digest(JSON.stringify(record))).slice(0, 24)
      : cleanText(row["Transaction ID"], "Transaction ID", 100);
    if (ids.has(id)) throw new InputError("Duplicate record detected. Use distinct Transaction IDs for legitimately identical transactions.");
    ids.add(id);
    rows.push({ id, ...record });
  }
  rows.sort((a, b) => a.id.localeCompare(b.id));
  const totalCents = rows.reduce((a, b) => a + b.amountCents, 0);
  if (!Number.isSafeInteger(totalCents) || cents(input.totalExpenses) !== totalCents) {
    throw new InputError("totalExpenses does not match the sum of the records.");
  }
  const payload = { dataMode: "fictional-test", currency: "USD", totalCents, expenses: rows };
  return {
    payload, contentHash: await digest(JSON.stringify(payload)),
    sourceUpdatedMs, sourceUpdatedAt: new Date(sourceUpdatedMs).toISOString(),
  };
}
async function boundedBody(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new InputError("Missing request body.");
  const chunks = []; let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); throw new InputError("Request exceeds 256 KiB."); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
const expenseConfig = {
  dataset: DATASET, snapshots: "expense_snapshots", receipts: "expense_sync_receipts",
  normalize: normalizePayload, rowsKey: "expenses", eventBased: false,
};
export const ingestExpenses = (request, env, now = Date.now()) => ingestDataset(request, env, expenseConfig, now);

// Configurations are server-owned constants, never identifiers from a request.
export async function ingestDataset(request, env, config, now = Date.now()) {
  const { dataset, snapshots, receipts, normalize, rowsKey } = config;
  if (request.method !== "POST") return problem("Method not allowed.", 405);
  // No CORS permissions: this endpoint is for the trusted server-side script.
  if (typeof env.EXPENSES_SYNC_SECRET !== "string" || env.EXPENSES_SYNC_SECRET.length < 43 || !env.DB) {
    return problem("Synchronization is not configured.", 503);
  }
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return problem("Expected application/json.", 415);
  }
  const timestamp = request.headers.get("x-sync-timestamp") || "";
  const requestId = request.headers.get("x-sync-request-id") || "";
  const signature = request.headers.get("x-sync-signature") || "";
  if (!/^\d{13}$/.test(timestamp) || Math.abs(now - Number(timestamp)) > WINDOW_MS ||
      !/^[a-zA-Z0-9-]{16,80}$/.test(requestId)) return problem("Invalid synchronization authentication.", 401);
  let raw, normalized;
  try { raw = await boundedBody(request); }
  catch { return problem("Invalid or oversized request body.", 413); }
  if (!await verify(env.EXPENSES_SYNC_SECRET, timestamp, requestId, raw, signature)) {
    return problem("Invalid synchronization authentication.", 401);
  }
  try { normalized = await normalize(JSON.parse(raw), now); }
  catch (error) { return problem(error instanceof InputError ? error.message : "Invalid JSON or date.", 400); }
  const { payload, contentHash, sourceUpdatedMs, sourceUpdatedAt } = normalized;
  const receivedAt = new Date(now).toISOString();
  try {
    const prior = await env.DB.prepare(`SELECT signature, accepted FROM ${receipts} WHERE request_id = ?`).bind(requestId).first();
    if (prior) return prior.signature === signature
      ? prior.accepted ? json({ ok: true, duplicate: true }) : problem("This request was previously rejected as stale or conflicting.", 409)
      : problem("Request ID was already used.", 409);
    // D1 batch is transactional. The version guard prevents older concurrent
    // requests from overwriting a newer snapshot. Receipts make retries safe.
    const results = await env.DB.batch([
      env.DB.prepare(`INSERT INTO ${receipts} (request_id, signature, received_ms, accepted) VALUES (?, ?, ?, 0)`).bind(requestId, signature, now),
      env.DB.prepare(`INSERT INTO ${snapshots} (dataset, source_updated_ms, source_updated_at, received_at, content_hash, payload_json) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(dataset) DO UPDATE SET source_updated_ms=excluded.source_updated_ms, source_updated_at=excluded.source_updated_at, received_at=excluded.received_at, content_hash=excluded.content_hash, payload_json=excluded.payload_json WHERE excluded.source_updated_ms > ${snapshots}.source_updated_ms OR (excluded.source_updated_ms = ${snapshots}.source_updated_ms AND excluded.content_hash = ${snapshots}.content_hash)`)
        .bind(dataset, sourceUpdatedMs, sourceUpdatedAt, receivedAt, contentHash, JSON.stringify(payload)),
      env.DB.prepare(`UPDATE ${receipts} SET accepted = CASE WHEN EXISTS (SELECT 1 FROM ${snapshots} WHERE dataset = ? AND source_updated_ms = ? AND content_hash = ?) THEN 1 ELSE 0 END WHERE request_id = ?`)
        .bind(dataset, sourceUpdatedMs, contentHash, requestId),
      env.DB.prepare(`DELETE FROM ${receipts} WHERE received_ms < ?`).bind(now - 86400000),
    ]);
    if (!results[1].meta.changes) return problem("Stale snapshot or conflicting data at the same source timestamp.", 409);
    return json({ ok: true, duplicate: false, rowCount: payload[rowsKey].length, totalCents: payload.totalCents, lastSuccessfulSync: receivedAt });
  } catch {
    // A simultaneous retry can lose the receipt uniqueness race; return success
    // only if it is exactly the same signed request.
    try {
      const prior = await env.DB.prepare(`SELECT signature, accepted FROM ${receipts} WHERE request_id = ?`).bind(requestId).first();
      if (prior?.signature === signature && prior.accepted) return json({ ok: true, duplicate: true });
    } catch { /* Return a generic failure without logging data or credentials. */ }
    return problem("Synchronization failed; the previous snapshot was preserved.", 503);
  }
}
export const readExpenses = (request, env, user, now = Date.now()) => readDataset(request, env, user, expenseConfig, now);
export function authorizeFinanceReader(request, env, user) {
  if (request.method !== "GET") return problem("Method not allowed.", 405);
  // Explicitly opt in only to public reads of the dedicated fictional datasets.
  // Ingestion and owner setup have separate authorization and never use this flag.
  if (env.FICTIONAL_TEST_PUBLIC_READ === "true") {
    return env.DB ? null : problem("Storage is not configured.", 503);
  }
  if (!user?.userId) return problem("Sign in to view the fictional test connection.", 401);
  const allowed = (env.EXPENSES_READER_IDS || "").split(",").map(x => x.trim()).filter(Boolean);
  // These are exact, explicitly approved ChatGPT login emails, obtained only
  // from the trusted Sites identity helper. Never use a query/body/header
  // supplied by a client as identity; never infer permission from a domain.
  // This accommodates owner setup when the platform account ID differs from
  // the site's scoped user ID. IDs remain the durable keys for user records.
  const approvedEmails = (env.EXPENSES_READER_EMAILS || "").split(",")
    .map(x => x.trim().toLowerCase()).filter(Boolean);
  const email = typeof user.email === "string" ? user.email.trim().toLowerCase() : "";
  if (!allowed.includes(user.userId) && (!email || !approvedEmails.includes(email))) {
    return problem("You are not authorized to view this dataset.", 403);
  }
  if (!env.DB) return problem("Storage is not configured.", 503);
  return null;
}
export async function readDataset(request, env, user, config, now = Date.now()) {
  const denied = authorizeFinanceReader(request, env, user);
  if (denied) return denied;
  try {
    const snapshot = await env.DB.prepare(`SELECT * FROM ${config.snapshots} WHERE dataset = ?`).bind(config.dataset).first();
    if (!snapshot) return json({ status: "awaiting-first-sync", dataMode: "fictional-test", [config.rowsKey]: [], lastSuccessfulSync: null });
    const payload = JSON.parse(snapshot.payload_json);
    if (payload.dataMode !== "fictional-test" || payload.currency !== "USD" || !Array.isArray(payload[config.rowsKey])) {
      throw Error("Unsupported snapshot");
    }
    return json({
      ...payload,
      sourceUpdatedAt: snapshot.source_updated_at, lastSuccessfulSync: snapshot.received_at,
      status: !config.eventBased && (now - Date.parse(snapshot.received_at) > 30 * 60000 ||
        now - snapshot.source_updated_ms > 30 * 60000) ? "stale" : "connected",
    });
  } catch { return problem("Data is temporarily unavailable.", 503); }
}
