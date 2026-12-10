# Illini Solar Car Financial Dashboard

Financial dashboard for searching historical purchases and reviewing budgets and sponsorships. Developed by Xinyue for ECE 217, Fall 2026, with AI-assisted coding using ChatGPT/Codex.

Live site: https://illini-solar-car-financial-dashboard.zxy1213141516.chatgpt.site/

Wiki documentation: https://wiki.illinisolarcar.com/w/index.php/Financial_Dashboard

## What this repository includes

- Dashboard interface, charts, search, CSV exports, and responsive styles.
- Google Apps Script importer in `public/records-import.gs`.
- Backend request validation and recorded-data API in `server/recorded-data.mjs`.
- Database schema and migrations in `db/` and `drizzle/`.
- Tests using fictional fixtures.
- Configuration examples and maintenance documentation.

This is a source-code handover, not a copy of the live database or account permissions. No live financial snapshot, database file, runtime secrets, dependency folder, or generated build is included. Legacy fictional demonstration code and tests are intentionally retained.

## Data flow

Original Google Sheets -> Apps Script -> standardized records in the consolidated sheet -> signed backend import -> Cloudflare D1 -> dashboard.

Apps Script prepares the standardized rows, writes them to the consolidation sheet, and sends the prepared dataset to the backend. The website Refresh button reads the stored snapshot; it does not run Apps Script.

## Code map

| Path | Responsibility |
| --- | --- |
| `public/records-import.gs` | Current V2 spreadsheet importer; install as `RecordedDashboard.gs` |
| `public/recorded-integration.js` | Recorded-data interface, filters and charts |
| `public/recorded-analytics.mjs` | Strict amount parsing and grouping |
| `public/finance-v2.mjs` | Budget matches, statuses, vehicle assignments and quality checks |
| `server/recorded-data.mjs` | Signed ingestion, validation, snapshots and sync history |
| `app/api/records/route.ts` | Dashboard data-read route |
| `app/api/sync/records/route.ts` | Recorded import route |
| `db/schema.ts` | D1 schema declarations |
| `drizzle/` | Existing schema migrations; do not rewrite applied migrations |
| `public/responsive.css` | Layout and chart presentation |
| `.env.example` | Names of server settings with no actual secret values |
| `.openai/hosting.json` | Existing Sites project identity and storage binding |
| `docs/USER_SUMMARY.md` | Business rules and a chronological record of UI changes |
| `docs/HANDOVER.md` | Access, configuration, verification and publication checklist |

## Local development

Use Node.js 22.13 or later. A modern Node version with `node:sqlite` is needed for the database tests.

```sh
npm run install:ci
npm run dev
```

A clean clone defaults to the portable execution profile. Local preview uses local storage and development identity behavior, not the production financial database or production access control. Configuration and data must be set up separately. A missing real-data snapshot must not be mistaken for a failed source-code export.

Run checks from a POSIX-compatible shell (Linux, macOS, or Windows WSL):

```sh
node --test tests/*.test.mjs
npx tsc --noEmit
npm run build
```

Local database initialization and hosted migrations are separate. Existing tests apply the migration SQL to in-memory SQLite. Preview and production D1 setup require the corresponding deployment workflow.

## Google Apps Script

Open the consolidated Google Sheet -> Extensions -> Apps Script. The script is separate from the website repository at runtime: changing a `.gs` file here does not update the installed Google script automatically.

Back up the existing script, then review `public/records-import.gs` before replacing `RecordedDashboard.gs`. Keep the existing properties and original import/menu functions unless a reviewed migration requires otherwise.

Required Script Properties:

- `DASHBOARD_SYNC_URL`
- `DASHBOARD_SYNC_SECRET`
- `DASHBOARD_SITE_ACCESS_TOKEN`

The incoming maintainer needs permission to read the source spreadsheets and maintain the consolidation sheet. Run and authorize `syncRecordedDashboard`, verify its result, then refresh the website and check Data Management. Review any installed triggers and their owners; do not assume a repository import transfers triggers or authorization.

## Hosting and database

The current application is a Vinext/Cloudflare Worker site managed through ChatGPT Sites. Structured records are stored in its connected Cloudflare D1 database using the `DB` binding.

The existing project manifest is retained for provenance. Do not change the project ID, deploy a new database over the live project, or apply production configuration merely to inspect the code.

A GitHub push is not configured to deploy this site. Existing publication still requires the supported Sites source/build/version/deploy workflow and editor access. A standalone Cloudflare deployment would require adapting platform identity, configuration and bindings; it is not automatically created by cloning this repository.

## Financial rules and limitations

- Source Subteam identifies a department, not a vehicle.
- Recorded expenses are not necessarily paid or reimbursed; NOT BOUGHT YET records are excluded.
- Negative values remain signed. Missing or unparseable values are not silently zeroed.
- Approved budgets use Accounts L; summary rows are excluded. Remaining budget uses uniquely budget-matched expenses, while organization-wide spending may include unmatched records.
- Sponsorship status is Received, Pending or Unknown. Combined time/project charts show Monetary + In-Kind contribution value, not cash received.
- The UI and integration are implemented, but real-data reconciliation and requirements review remain ongoing.

Review exact current rules and UI behavior in source and the wiki before changing calculations. Older `docs/*REVIEW.md` documents describe earlier project phases and may not describe the current UI.
