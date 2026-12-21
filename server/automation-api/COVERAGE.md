# Coverage map: mocked specs → realtime specs

`server/tests/playwright` has **296 tests in 15 files** (mocked Prisma, run on every PR). A mocked test stays only if it adds business value a live test cannot give; the rest were deleted or moved here. This suite has **458**
(454 in the gate, plus one `@shared-state` and three `@known-defect`: `type: null` on a product edit is a 400, a deactivated salesperson's token still works, a double-clicked Finalise can answer "already exists"). Tests that were removed for having no business value (Slack card layout, version label, "record vanishes mid-request" races, repeated Prisma error mapping, duplicated unit tests) are not tracked below.

| Status | Meaning |
|---|---|
| ✅ Covered | The behaviours that matter are asserted against the deployed system |
| 🟡 Partly | Core path covered; the listed gaps are not |
| ❌ Gap | Nothing covered yet |
| 🔒 Stays mocked | Pure unit logic, or needs something a shared live environment cannot give (live TOTP codes, rate-limit exhaustion, Slack, startup scripts) |

## Auth, users, settings, security

| Mocked spec (tests) | Status | Realtime spec | Still missing |
|---|---|---|---|
| `access-control` (121) | ✅ | `access-control`, `access-control-more` | Every route in the API sits in a guard table here (admin / super admin / salesperson / any user), plus token handling. The mocked suite also fails when a route is added without a row; this one cannot see the route list of a deployed server |
| `auth` (18) | ✅ | `auth`, `auth-rules`, `smoke` | Sign-in shape, cookie, token claims, sign-in / sign-out audit, failed logins, inactive account. Login is limited to 20/hour, so there are few sign-in scenarios on purpose |
| `accounts-flow` (36) | ✅ | `accounts-rules`, `users`, `auth` | Profile, password change, app settings, user create / update / reset / delete rules, audit trail |
| `auth-users` (46) | ✅ | `accounts-rules`, `users` | Role matrix, super-admin protection, demotion (incl. live token re-check), delete protection, shift moves. Demoting the **root** super admin runs when `E2E_ROOT_SUPERADMIN_USERNAME` is set (the name is configuration of the target environment) and skips otherwise |
| `users` (19) | ✅ | `users`, `accounts-rules` | — |
| `settings` (16) / `settings-audit-locks` (35) | ✅ | `accounts-rules`, `locks-rules`, `users` | Profile, password, app settings, audit rows, day lock / auto-lock rules. Auto-lock is time-dependent: the scenario skips itself before 1 AM India |
| `audit-logs` (19) | ✅ | `accounts-rules` | Access, content of rows for customer / ledger / rate / user / shift events, filters, paging, filter options |
| `app` (23) | 🟡 | `smoke`, `security`, `access-control-more` | Headers, CORS, bad tokens, 404 shape. Body-parsing edge cases and the login rate limit stay mocked |
| `error-handling` (12) | 🟡 | `security`, `access-control-more` | No stack traces / SQL in errors is covered. The 6 "record vanishes between read and write" races stay mocked |
| `health` (3), `shifts` (5) | ✅ | `smoke`, `users` | — |
| `version` (7) | 🟡 | `smoke` | `/health` reports a version and commit. `detectVersion` / `versionLabel` stay mocked |
| `mfa` (32) | 🔒 | none | By decision there are no MFA tests in the realtime suite. Stays mocked |

## Catalog and rates

| Mocked spec (tests) | Status | Realtime spec | Still missing |
|---|---|---|---|
| `categories` (20), `catalog` (31), `catalog-flow` (21), `products` (27) | ✅ | `catalog`, `catalog-rules` | Limits, rename clash, reactivation (a product cannot come back while an active product holds its name), soft delete, cascade (a category switched off by edit or delete takes its products and their current rates with it), taking a product out of its category (`category_id: null`), reorder, salesperson refusals. Product names are **not unique** in the real database (the mocked suite asserts a 400 by faking the DB error), so a duplicate product name is accepted |
| `rates` (18), `rates-flow` (19), `rates-logic` (21) | ✅ | `catalog`, `catalog-rules` | Current vs history, in-place price edit, date change creates a new row, removal, historical lookup, purchase price hidden, super-admin backdating |

## Inventory, locks, reports

| Mocked spec (tests) | Status | Realtime spec | Still missing |
|---|---|---|---|
| `inventory` (19) | ✅ | `inventory`, `inventory-flow`, `inventory-logic` | — |
| `inventory-flow` (30) | ✅ | `inventory`, `locks`, `inventory-flow` | Done in batch 2 on an isolated far-past day (no `@shared-state` needed): full day, chain, locks, propagation. Not covered: Slack events, audit rows |
| `inventory-logic` (47) | ✅ | `inventory-flow`, `inventory-logic` | Computed values, per-shift columns, several salespersons on one shift, user-filtered chain, unfinalised view, multi-day range sums |
| `inventory-lock` (20), `locks-audit-flow` (25) | ✅ | `locks`, `locks-rules`, `inventory-flow` | Lock / unlock / re-lock propagation (also read back through the next day's shifts summary), auto-lock, shift-lock scopes, audit rows |
| `reports` (15), `reports-flow` (17), `reports-logic` (21) | ✅ | `reports`, `reports-rules` | A day worked out by hand through every report, last-shift-only night stock, range rule, rate on the end date, role filtering (`?userId=` on a day and on a range), item order by category then product position (day and per-salesperson reports, with products created out of order), date validation |

## Customer credit

| Mocked spec (tests) | Status | Realtime spec | Still missing |
|---|---|---|---|
| `customers` (157) | ✅ | `customers`, `customers-rules` | Done in batch 1: create/update/delete/restore rules, search, status and activity filters, paging, list totals, reorder, entry create/edit/delete rules (balance floor, `allow_excess`, products and quantities), ledger paging and column filters, statement, report, daily-summary (views, totals, advance), by-salesperson. Audit rows for entry edit / delete and customer delete / restore are asserted, and the removed `…/reverse` route is a 404 that changes nothing. Not covered: legacy `REVERSAL` rows and `OPENING` entries (cannot be created through the API, so they stay mocked) |
| `customer-credit-aggregate` (8) | ✅ | `customers-rules`, `sales-credit` | Split by salesperson, admin column, matching totals, date rules |
| `sales-credit` (41) | ✅ | `sales-credit`, `sales-credit-rules` | List, ledger, entry rules, locks (day, credit shift lock, stock-only lock, finalised shift), duplicate 409, own-entries summary. The 20-entries-a-minute limit (429) stays mocked: the suite itself waits it out |
| `ledger-filters` (15) | ✅ | `customers-rules` | The filters are exercised over the API; the pure helper stays mocked |

## Stays mocked by design

| Mocked spec | Why it adds value and cannot be live |
|---|---|
| `unit-utils`, `ledger-filters` | Pure functions (stats, `parseId`, schemas, middleware, ledger maths, filters): exact and fast |
| `settings-audit-locks`, `scripts` | Lock + propagation rolling back as one transaction, unlock, auto-lock with a frozen clock (India calendar day, nothing before 1 AM, never today, a manual unlock is respected), `lock-previous-dates` and `seed-super-admin` at startup |
| `rates-logic`, `catalog`, `inventory-logic`, `app`, `sales-credit` | A failed rate write leaves the old rate, backdating judged by the India date just after IST midnight (needs a frozen clock; live only between 00:00 and 05:30 IST), audit-log day filters on India-time bounds (`settings-audit-locks`), product + rate in one transaction, null / missing-shift openings, dev-only stack traces, DB failure while checking a role, login and sales-credit rate limits, an old duplicate entry (needs a 60 s wait live) |
| `access-control` | Fails when a route is added without a guard row; a deployed server cannot list its routes |
| `slack`, `slack-events` | Delivery never breaks a request, ID resolution, shift / day-summary maths. A live run would post to a real channel |
| `customers`, `customer-credit-aggregate` (legacy data) | `REVERSAL` and `OPENING` rows, and customers with no recorded creator, can no longer be created through the API |
| `mfa` | Needs live TOTP codes |

## Server code the live suite does not reach

Measured by running the deployed server under `NODE_V8_COVERAGE` for a full live run (separate admin, non-root super admin and
root accounts, `E2E_INCLUDE_ALL=true`) and merging with the mocked suite's coverage: live 84.6 % lines / 91.6 % branches,
mocked 71.1 % / 73.1 %, together 96.8 % / 95.9 % (routes and middleware 100 %). What neither suite reaches is left on purpose:

| Code | Why it is not tested |
|---|---|
| `utils/slack.js` card rendering | Card layout is deliberately untested; delivery and maths are mocked |
| `P2025` catches after a `findUnique` check (products, categories, rates) | Only a record deleted between two queries reaches them |
| Non-admin `?userId=` refusals in the inventory aggregate and range views | Unreachable: both routes are guarded by `isAdmin` first |
| `\|\| 0`, `?? 999`, `\|\| 'Uncategorized'` fallbacks in reports and inventory | Columns are `NOT NULL` with defaults; the API cannot store the missing value |
| Production cookie `sameSite: 'none'`, admin-logout Slack card, audit-log JSON parse fallback | Production-only setting, a Slack post, and a malformed stored value |

## Status

All batches are done: customers, inventory (full day, logic), catalog and rates, reports, accounts / audit / settings, access control,
sales credit and locks. New endpoint behaviour gets a spec here as well as in `server/tests/playwright`.

## Assertion hardening (December 2026)

Tests that passed whatever the server did were tightened to exact behaviour: status ranges (`[403, 404]`, `< 500`) now pin the
status and message, `if (row) expect(...)` became a hard expectation, "the list never includes the caller" now checks the caller's
id, and refused writes check that nothing changed (ledger untouched, no product created, no shift locked, reorder rolled back).
New: same-day rate re-activation wins the dated lookup; a typeless, uncategorised product through the daily, range,
per-salesperson and range-aggregate views; a product with no rate in the per-salesperson report; a salesperson payment with products.

## Business regression scenarios (December 2026)

An audit of every live spec against the business rules (shift chain, stock hand-over, locks, rates, reports, credit, roles) found the
rules themselves well covered and these scenarios not covered at all. They live in `business-regression.spec.ts`:

| Scenario | Why it matters |
|---|---|
| Opening stock on the next calendar day for end of a 30-day month, end of a 31-day month, 28 Feb (normal year), 29 Feb, 28 Feb before a leap day, 31 Dec; unlock clears it, lock brings it back | The server works out "the next day" itself (`setDate(getDate() + 1)`); nothing checked it away from a mid-month date. Mutation check: a "+2 days on the 30th" change is caught |
| A chain of three days across New Year (each day opens with the last closing, totals and the range view add up) | Day-to-day carry was only tested for one hop |
| Stock the next day's Morning already entered survives lock, unlock and re-lock of the previous day | The unlock rewrites next-day rows; nothing proved it leaves a salesperson's own numbers alone. Mutation check: widening that update is caught |
| A day locked by hand with nobody's closing stock opens the next day at 0 | Propagation writes a zero for every active product |
| Re-finalising after an admin reopens the last shift replaces the hand-over; reopening the first shift leaves later shifts' numbers | Edits after the fact are the usual source of a wrong opening stock |
| A double-clicked stock save, several day locks at once, two salespersons saving at once | One row, one lock, the sum of both |
| The same credit sent three times at once is recorded once; two payments that together exceed the balance are not both taken | Money. Both hold today |
| A double-clicked Finalise | Data is right (one lock, one hand-over, never a 5xx); see the defect below |

The fixtures gained `dayOn(date)` (a business day on a chosen date) and `openDay(date?)` (a random far-past date, opened first).

### Defects found (open, tagged `@known-defect`)

| Area | Behaviour | Test |
|---|---|---|
| Deactivated salesperson | Sign-in is refused, but the token already issued (2 h) keeps reading **and writing** stock, rates, reports and settings. Only `/api/sales-credit` re-checks the account (`isSalesperson`); `verifyToken` does not | `business-regression.spec.ts` |
| `POST /api/inventory/daily` with `finalize` sent several times at once | About 4 % of rounds one copy answers 400 "A record with those values already exists" (a unique-key race in a concurrent upsert, probably the shift lock; not pinned down). The data ends right, the user is told their save failed | `business-regression.spec.ts` |

### A flaky-suite cause fixed (not a product bug)

The old random-day fixtures failed more often the longer a database lived. Reading a past day auto-locks it, and the server locks
every past day with stock when it starts, so each run left more locked far-past days behind (the old cleanup released only the
scenario's own date, never the next day it read). A later random date that landed on one was refused with 403 on the first save.
Measured on a database after a few dozen runs: 4 to 6 % of random days locked, 1 to 3 failures in most full runs, always a
different test. `day` and `dayOn` now open their dates first and release the next day afterwards (an admin unlock is respected by
the auto-lock and the startup lock); scenarios that pick their own date use `openDay()`. The one auto-lock scenario needs a day
nobody unlocked, so it draws from a 400-year pool and skips itself in the rare case of a date unlocked in an earlier run.

## Defects found while converting (all fixed)

| Area | Behaviour | Test |
|---|---|---|
| `GET /api/customers/:id/ledger?from=2026-13-45` | An impossible calendar date in a ledger filter was a **500** | **Fixed** (`utils/ledgerFilters.js`); `customers-rules.spec.ts`, now in the gate |
| `POST /api/inventory/daily` quantities | A non-numeric quantity was silently stored as 0 | **Fixed** (`stockQuantity` in `utils/validate.js`: blank or -9,999,999 to 9,999,999, else 400). Negatives are **allowed** on purpose and flow through `total_stock` / `remaining` / `total_cost`; `inventory.spec.ts`, now in the gate |
| `POST /api/inventory/daily` product | An unknown `product_id` answered 400 "Cannot delete: this record has associated data" | **Fixed**: 400 `Unknown product: <ids>`; `inventory.spec.ts` |
| `POST` / `PUT /api/products` with an unknown `category_id` | 400 "Cannot delete: this record has associated data" (the generic FK message) | **Fixed**: 400 `Category not found`, nothing written; `catalog-rules.spec.ts` |
| `POST` / `DELETE /api/inventory/lock/shift-lock/:date/:shiftId` with an unknown shift | The same generic FK message on a lock | **Fixed**: 404 `Shift not found`, nothing locked; `locks-rules.spec.ts` |
| Product names | Two products could share a name (no DB unique index, so the `P2002` branch was unreachable) | **Fixed** in the controller: active names are unique, trimmed and case-insensitive; `catalog-rules.spec.ts`. No migration: an index would fail on existing duplicates |
