import { normalizePayload } from "../../server/expense-sync.mjs";
import { normalizeBudgets } from "../../server/budget-sync.mjs";
import { normalizeSponsorships } from "../../server/sponsorship-sync.mjs";
import { fixture as sponsorshipFixture, now } from "./sponsorship-fixture.mjs";
export { now };
export function rawFinance() {
  const lastUpdated = new Date(now).toISOString();
  return {
    expenses: { dataMode: "fictional-test", lastUpdated, totalExpenses: 6100,
      expenses: [
        ["Solar Cells", 2500, "Electrical", "Argo", "Paid", "2026-10-01"],
        ["Carbon Fiber", 1200, "Mechanical", "Brizo", "Paid", "2026-10-05"],
        ["Battery Components", 1800, "Electrical", "Calypso", "Paid", "2026-10-10"],
        ["Testing Equipment", 600, "Operations", "Delos", "Encumbered", "2026-10-15"],
      ].map(([Description, Amount, Subteam, Vehicle, status, Date]) => ({ Description, Amount, Subteam, Vehicle, Date, "Financial Status": status })) },
    budgets: { dataMode: "fictional-test", lastUpdated, totalBudget: 10000,
      budgets: [["TEST-B001", "Electrical", "Argo", 4000], ["TEST-B002", "Mechanical", "Brizo", 2000],
        ["TEST-B003", "Electrical", "Calypso", 3000], ["TEST-B004", "Operations", "Delos", 1000]]
        .map(([id, Subteam, Vehicle, Amount]) => ({ "Budget ID": id, "Start Date": "2026-01-01", "End Date": "2026-12-31", Subteam, Vehicle, "Budget Amount": Amount })) },
    sponsorships: sponsorshipFixture(),
  };
}
export async function financeFixture(raw = rawFinance()) {
  const [expenses, budgets, sponsors] = await Promise.all([
    normalizePayload(raw.expenses, now), normalizeBudgets(raw.budgets, now), normalizeSponsorships(raw.sponsorships, now),
  ]);
  return { dataMode: "fictional-test", currency: "USD", readAt: new Date(now).toISOString(),
    expenses: expenses.payload.expenses, budgets: budgets.payload.budgets, sponsorships: sponsors.payload.sponsorships,
    sources: Object.fromEntries(["expenses", "budgets", "sponsorships"].map(key => [key,
      { available: true, lastSuccessfulSync: new Date(now).toISOString(), sourceUpdatedAt: new Date(now).toISOString() }])) };
}
