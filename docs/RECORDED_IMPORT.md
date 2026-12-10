# Recorded integration V2

## Confirmed rules

- Total Budget is Accounts L Official Reallocated, detail rows 2–11 (SSC FA24), 14–33 (SSC SP25), 37–40 (SSC FA25). Summary rows never contribute. Accounts O is official remaining; N is working remaining and is never substituted.
- NOT BOUGHT YET is Planned, excluded from expense counts, charts and budget expense matching. Negative adjustments remain signed. Multiple categories do not duplicate a transaction amount.
- Each recorded expense is matched against its period-specific SSC category and approved budget item. No match or multiple valid matches stays Unassigned. Budget Remaining uses only uniquely budget-matched recorded expenses. Organization-wide recorded expenses include Unassigned; the UI explains the different coverage.
- Invalid related amounts make the corresponding budget remaining unavailable. No coercion of text expressions, blanks or missing data to zero. Credit amounts are excluded from positive-only rings and disclosed separately.
- Receipt status accepts trimmed Received / Recieved and Pending; all other values are Unknown. Date Confirmed and LOI booleans never imply verified confirmation. Confirmed requires Verified, evidence URL, reviewer and verification timestamp; it overlaps receipt statuses.
- Vehicle assignment requires a separate confirmed Vehicle_Mapping and evidence. No vehicle inferred from dates, project labels or spending.

## Upgrade (existing owner)

Download `/records-import.gs` and replace the entire existing `RecordedDashboard.gs` file. Save and run `syncRecordedDashboard` once using the school account with access to both original spreadsheets. Existing Script Properties and `syncAllData` menu remain unchanged. No public Drive file, additional key, or web-app deployment is needed.

The adapter reads original books without writes. It writes only the bound consolidation spreadsheet, after all three sources and headers validate. Original User, Final Approver, contact and responsible-person fields are not exported. Source row and original source links are preserved. Original Accounts columns beyond O are not read.

Own normalized tabs are refreshed as schemaVersion 2. Manual tabs are created only if missing and never cleared: Vehicle_Mapping, Budget_Metadata, Sponsor_Aliases, Sponsorship_Verification. Source IDs use hashes of allowed record content plus an occurrence suffix. Row movement preserves IDs for nonidentical records; content edits create new IDs and require manual mapping re-review. Repeated identical records are retained, not automatically deleted.

Existing old snapshot stays readable until the owner runs the new script. Legacy budget remaining is recalculated from approved L and source M, not the old wrong N pairing. Enhanced metadata-dependent features show a sync-needed label. After a V2 snapshot is accepted, V1 imports are rejected to protect mappings. Use the new adapter for all future syncs; retired legacy export triggers may then be removed by the owner.

The adapter preserves display values, exports source dates as calendar dates, guards source header changes, blocks empty sources and bounds payload to 1.5 MiB. Original dates are not payment dates. Hard-coded audited budget blocks are intentional: a future budget block requires a reviewed adapter update. Fiscal-year boundaries and subteam/vehicle mappings require explicit manual entries and are not inferred from funding codes.

## Storage and access

The existing owner-approved public read-only audience and RECORDS_PUBLIC_READ flag are preserved. Ingestion still requires timestamped HMAC-SHA256 and existing Script Properties; tokens are never placed in source, cells, browser storage or logs. Whole snapshot and success history commit atomically. Duplicate batch IDs with different content, duplicate record IDs, stale versions and invalid input cannot replace the active snapshot. Authenticated validation/storage failures log metadata-only diagnostics. Latest 50 attempts are displayed; history begins with this upgrade.

GET /api/records is no-store and returns active normalized records and synchronization history. Failure retains the previous batch. Original fictional endpoints and snapshots remain independent and unchanged. Migration 0004 adds only the history schema; it contains no source data.

## Verification

Run `node --test tests/*.test.mjs`, TypeScript and the standard Site build. Tests use fictional fixtures only and include read-only original mocks, shifted Calypso columns, source-header guards, manual mapping persistence, category deduplication, planned exclusions, budget matching ambiguity, signed credits, unknown amounts, V2 downgrade protection, idempotency and atomicity, source navigation and dashboard interactions. The managed browser preview relay is unavailable in this environment; mobile CSS and original vehicle photos are retained, with browser visual verification not completed. A real V2 import is complete only after the owner runs the Apps Script and observes success.
