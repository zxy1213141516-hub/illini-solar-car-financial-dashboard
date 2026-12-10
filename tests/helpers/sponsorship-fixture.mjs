export const now = Date.parse("2026-10-23T18:00:00.000Z");
export const fields = ["Sponsorship ID", "Sponsor", "Type", "Status", "Amount", "Commitment Date", "Received Date", "Description"];
export const sheetRows = () => [
  ["TEST-S001", "Fictional Cash Partner A", "Cash", "Received", 5000, "2026-10-01", "2026-10-05", "Test cash sponsorship"],
  ["TEST-S002", "Fictional Cash Partner B", "Cash", "Pending", 3000, "2026-10-10", "", "Test cash commitment"],
  ["TEST-S003", "Fictional Materials Partner", "In-kind", "Received", 1500, "2026-10-02", "2026-10-08", "Test materials estimated value"],
  ["TEST-S004", "Fictional Components Partner", "In-kind", "Pending", 800, "2026-10-15", "", "Test components estimated value"],
];
export const fixture = () => ({ dataMode: "fictional-test", lastUpdated: new Date(now).toISOString(),
  sponsorships: sheetRows().map(row => Object.fromEntries(fields.map((field, i) => [field, row[i]]))) });
