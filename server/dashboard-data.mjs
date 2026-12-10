import { authorizeFinanceReader } from "./expense-sync.mjs";
const json = (body, status = 200) => Response.json(body, { status, headers: {
  "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff",
} });
export async function readDashboardData(request, env, user, now = Date.now()) {
  const denied = authorizeFinanceReader(request, env, user);
  if (denied) return denied;
  try {
    // One SELECT observes all three stored snapshots at a single database read.
    // Source exports are independent; retain each source's timestamp honestly.
    const result = await env.DB.prepare(`
      SELECT 'expenses' AS source, payload_json, source_updated_at, received_at FROM expense_snapshots WHERE dataset = ?
      UNION ALL SELECT 'budgets', payload_json, source_updated_at, received_at FROM budget_snapshots WHERE dataset = ?
      UNION ALL SELECT 'sponsorships', payload_json, source_updated_at, received_at FROM sponsorship_snapshots WHERE dataset = ?
    `).bind("fictional-expenses-v1", "fictional-budgets-v1", "fictional-sponsorships-v1").all();
    if (result.success === false) throw Error("Read failed");
    const response = { dataMode: "fictional-test", currency: "USD", readAt: new Date(now).toISOString(), sources: {},
      expenses: null, budgets: null, sponsorships: null };
    for (const source of ["expenses", "budgets", "sponsorships"]) {
      const record = result.results.find(row => row.source === source);
      response.sources[source] = { available: Boolean(record), lastSuccessfulSync: record?.received_at || null,
        sourceUpdatedAt: record?.source_updated_at || null };
      if (!record) continue;
      const payload = JSON.parse(record.payload_json);
      if (payload.dataMode !== "fictional-test" || payload.currency !== "USD" || !Array.isArray(payload[source])) {
        throw Error("Unsupported snapshot");
      }
      response[source] = payload[source];
    }
    return json(response);
  } catch { return json({ error: "Synchronized financial data is temporarily unavailable." }, 503); }
}
