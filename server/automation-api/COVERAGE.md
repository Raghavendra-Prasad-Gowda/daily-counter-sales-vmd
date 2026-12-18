# Coverage map: mocked specs → realtime specs

`server/tests/playwright` has **1,123 tests in 38 files** (mocked Prisma, run on every PR). This suite has **244**
(240 in the gate). It is **not** a one-to-one conversion: it covers the core of each area, so this file says, per
mocked spec, what is covered and what is still missing.

Keep it current: when a mocked spec is added, removed, or its tests move here, update the row in the same PR.

| Status | Meaning |
|---|---|
| ✅ Covered | The behaviours that matter are asserted against the deployed system |
| 🟡 Partly | Core path covered; the listed gaps are not |
| ❌ Gap | Nothing covered yet |
| 🔒 Stays mocked | Pure unit logic, or needs something a shared live environment cannot give (live TOTP codes, rate-limit exhaustion, Slack, startup scripts) |

## Auth, users, settings, security

| Mocked spec (tests) | Status | Realtime spec | Still missing |
|---|---|---|---|
| `access-control` (121) | 🟡 | `access-control` | The matrix has ~41 endpoints; the mocked suite checks every protected route (71 no-token + 49 role rows). Add the remaining routes (rates `PUT/DELETE` ids, customer sub-routes, sales-credit entries). |
| `auth` (18) | 🟡 | `auth`, `smoke` | Register role rules per role; logout audit event |
| `accounts-flow` (36) | 🟡 | `auth`, `users` | Profile update success, app-settings update success, user update rules, logout |
| `auth-users` (46) | 🟡 | `users` | User update rules (16), delete protection when the user has records (6), super-admin protection (needs a super admin, 2 + demotion rules), register role matrix |
| `users` (19) | 🟡 | `users` | Update validation, delete referential protection |
| `settings` (16) / `settings-audit-locks` (35) | 🟡 | `users` (shifts and settings), `locks` | Profile and change-password success paths (they change the E2E account), app-settings update, audit-log query handling (7), day-lock auto-lock rules (7) |
| `audit-logs` (19) | 🟡 | `users` | Only "a super admin can read it" is covered. Filters, paging, date range, action/table filters |
| `app` (23) | 🟡 | `smoke`, `security` | Headers and CORS basics are covered. Routing and request-parsing edge cases; login rate limiting stays mocked |
| `error-handling` (12) | 🟡 | `security` | No stack traces / SQL in errors is covered. The 6 "record vanishes between read and write" races stay mocked |
| `health` (3), `shifts` (5) | ✅ | `smoke`, `users` | — |
| `version` (7) | 🟡 | `smoke` | `/health` reports a version and commit. `detectVersion` / `versionLabel` stay mocked |
| `mfa` (32) | 🔒 | `users` (status only) | Enrolment, TOTP and backup-code login need live authenticator codes. Keep mocked |

## Catalog and rates

| Mocked spec (tests) | Status | Realtime spec | Still missing |
|---|---|---|---|
| `categories` (20), `catalog` (31), `catalog-flow` (21), `products` (27) | 🟡 | `catalog` | Update validation (names, units, duplicate on rename), `PATCH /reorder` for both, list filters, field-level rules |
| `rates` (18), `rates-flow` (19), `rates-logic` (21) | 🟡 | `catalog` | `PUT /api/rates/:id` rules (a changed `effective_date` creates a new entry), `DELETE` (`is_current = false`), several historical `?date=` lookups, creation rules |

## Inventory, locks, reports

| Mocked spec (tests) | Status | Realtime spec | Still missing |
|---|---|---|---|
| `inventory` (19) | 🟡 | `inventory` | Shift-aware reads for admin vs salesperson, aggregate/summary edge cases |
| `inventory-flow` (30) | ✅ | `inventory`, `locks`, `inventory-flow` | Done in batch 2 on an isolated far-past day (no `@shared-state` needed): full day, chain, locks, propagation. Not covered: Slack events, audit rows |
| `inventory-logic` (47) | 🟡 | `inventory`, `inventory-flow` | Computed values, per-shift columns, route return, 3 PM stock, night stock, aggregate chain and range maths are covered for one product. Missing: several salespersons on one shift summed together, filtered-by-user chain, multi-day range sums |
| `inventory-lock` (20), `locks-audit-flow` (25) | 🟡 | `locks` | Auto-lock behaviour, opening-stock propagation to the next day and its removal on unlock, locks on past dates |
| `reports` (15), `reports-flow` (17), `reports-logic` (21) | 🟡 | `reports` | Aggregation maths across shifts and days (9 + 6), per-salesperson numbers (6), rate-per-date accuracy |

## Customer credit

| Mocked spec (tests) | Status | Realtime spec | Still missing |
|---|---|---|---|
| `customers` (157) | ✅ | `customers`, `customers-rules` | Done in batch 1: create/update/delete/restore rules, search, status and activity filters, paging, list totals, reorder, entry create/edit/delete rules (balance floor, `allow_excess`, products and quantities), ledger paging and column filters, statement, report, daily-summary (views, totals, advance), by-salesperson. Not covered: legacy `REVERSAL` rows and `OPENING` entries (cannot be created through the API), the audit rows written by edits and deletes |
| `customer-credit-aggregate` (8) | 🟡 | `sales-credit` | Totals, empty days, inactive salespersons |
| `sales-credit` (41) | 🟡 | `sales-credit` | Role guard rows, `daily-summary` rules (6), **locks (7): closed once the shift or day is locked** (needs `@shared-state`), entry validation edge cases. The rate limit stays mocked |
| `ledger-filters` (15) | 🔒 | `customers` (API side: gap) | The pure helper stays mocked; the same filters over the API are in the `customers` gap above |

## Stays mocked by design

| Mocked spec (tests) | Why |
|---|---|
| `unit-utils` (55), `utils-unit` (25) | Pure functions (stats, `parseId`, schemas, middleware, ledger maths): fast, exact, no environment needed |
| `slack` (60), `slack-events` (6) | Slack card shapes and delivery; a live run would post to a real channel |
| `scripts` (13) | `lock-previous-dates` and `seed-super-admin` run at server start |
| `mfa` (32) | Needs live TOTP codes |
| `error-handling` races (6), login/sales-credit rate limits (2) | Cannot be triggered safely against a shared environment |

About 220 of the 1,123 mocked tests stay mocked by design. The remaining ~900 describe API behaviour; this suite
already asserts the core of it, and the ❌/🟡 rows above are the work left.

## Suggested order for the remaining work

1. ~~`customers` gaps~~ — done (batch 1, `customers-rules.spec.ts`, 65 tests; found one defect, below).
2. ~~`inventory-logic` and the full-day flow~~ — done (batch 2, `inventory-flow.spec.ts`, 20 tests, on an isolated far-past day, so it is in the gate; needs a super admin).
3. Rates and catalog rules (update, delete, reorder, historical lookup).
4. Reports maths on a controlled day.
5. Auth/users rules, audit-log queries, remaining access-control rows.

## Defects found while converting

| Area | Behaviour | Test |
|---|---|---|
| `GET /api/customers/:id/ledger?from=2026-13-45` | An impossible calendar date in a ledger filter is a **500** (`RangeError: Invalid time value` in `utils/ledgerFilters.js` `parseDate`); statement, report and daily-summary answer 400 | `@known-defect` in `customers-rules.spec.ts` (excluded from the gate until fixed) |
