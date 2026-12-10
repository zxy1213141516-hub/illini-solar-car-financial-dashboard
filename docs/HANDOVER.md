# Maintenance handover

## 1. Confirm the receiving repository and maintainers

Use a private repository initially. The receiving team should decide visibility and add incoming maintainers through their own accounts. Do not share passwords or personal account sessions.

This export is a fresh source snapshot from Sites commit `4fb81837219a900b67371e50e3ac795ac02a848c`. It omits the prior repository's Git history to avoid carrying unnecessary historical artifacts into a new repository.

## 2. Access required separately from this code

| Resource | What to obtain |
| --- | --- |
| Original Accounting and Sponsorship Sheets | Read permission for the account running imports |
| Consolidated Google Sheet and bound script | Edit/maintenance permission; confirm ownership continuity |
| Apps Script authorization and triggers | Authorize under the designated account; review and recreate required triggers without duplicate schedules |
| Existing ChatGPT Sites project | Appropriate owner/editor access, where supported |
| Runtime configuration and D1 binding | Owner-assisted verification and secure configuration handover |
| Live financial data | Access through the approved site/Sheets; this repository contains no production snapshot |

The project owner must confirm that incoming maintainers can actually manage the existing hosting project. A code export does not transfer the Sites project or its database to a different account.

## 3. Configuration mapping

| Google Apps Script property | Server configuration | Purpose |
| --- | --- | --- |
| `DASHBOARD_SYNC_URL` | Recorded route is `/api/sync/records` | Existing importer accepts the historical URL ending in `/api/sync/expenses` and derives the recorded endpoint |
| `DASHBOARD_SYNC_SECRET` | `EXPENSES_SYNC_SECRET` | Same private signing key, configured independently on each side |
| `DASHBOARD_SITE_ACCESS_TOKEN` | `RECORDS_SITE_ACCESS_TOKEN` / platform service access | Script credential for the current hosting service |

Other server settings are documented by name in `.env.example`. It is a template with safe/disabled defaults, not a copy of production settings. In particular, import enablement, owner/reader permissions, public-read flags and platform service access must be checked separately. Do not commit their real values.

The current site has owner-approved public read-only access to real data. This export does not change that setting. Do not infer from the template's disabled defaults that the live site is private.

## 4. Verify before retiring the previous maintainer

1. Clone the new private repository and confirm required source files exist.
2. Install dependencies and run the tests and build described in README.
3. Confirm access to the existing source sheets, consolidation sheet, script and hosting project.
4. Confirm the installed script version, properties and any trigger owners.
5. Run one authorized sync and confirm the successful timestamp and counts in Data Management.
6. Compare a sample of source and displayed records, including budget matching and sponsorship statuses.
7. Verify that incoming maintainers can perform a reviewed website change through the supported hosting workflow.
8. Only then retire obsolete authorizations and arrange any required secret rotation.

## 5. Export safety and scope

Only tracked source files were extracted. Dependency folders, local environment files, local database state, generated build output and the tracked old `site.tar.gz` deployment artifact were excluded. Common literal credential/private-key patterns were checked. This is a bounded pattern check, not a guarantee that every possible sensitive string can be detected.

Source spreadsheet IDs, public site URLs, business-rule documentation and fictional fixtures remain because they are part of the working integration. Do not add production financial exports, receipts or downloaded D1 data to the repository.

No CI/CD deployment workflow or public repository was created by this export. Do not automatically publish a site when importing this code into GitHub.

Two historical regression tests originally read old Git commits. This export includes the same three baseline files under `tests/fixtures/history-baselines/` and reads them directly so tests work in a fresh repository. Runtime source is unchanged. Baseline origins: dashboard HTML from `782893a4ad549e7752e751342cbf3bd022f2df7b`; legacy Code.gs and Budgets.gs from `69e103c0337f187a3173938b18bcad9b441d2c10`.
