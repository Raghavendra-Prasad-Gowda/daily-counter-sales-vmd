# Codebase Audit & Test-Coverage Report

Date: 2026-10-09 · Branch: `feature/api-test-coverage` · Scope: `server/` (full), `client/` (security/contract scan), dependencies, CI.

## 1. Result at a glance

| | Before | After |
|---|---:|---:|
| Tests | 222 (199 + 23 customer-ledger) | **503** in 23 spec files |
| Server line coverage | 67.8 % | **99.5 %** |
| Branch coverage | 76.3 % | **85.9 %** |
| Function coverage | 66.7 % | **97.2 %** |
| `inventory.controller.js` | 37 % | 99 % |
| `reports.controller.js` | 56 % | 99 % |
| `rates.controller.js` | 65 % | 99 % |
| `utils/slack.js` | 19 % | 99.9 % |
| Endpoints with auth/role-guard tests | partial | **all 51 guarded routes** (matrix) + public `/login`, `/health`, `/` |

CI now runs `npm run test:coverage` (fails below 95 % lines / 90 % functions / 80 % branches) and triggers on PRs to **`main` and `develop`** (it previously ignored `develop`).

## 2. How endpoint coverage is guaranteed

* `access-control.spec.js` — every route × {no token, malformed, wrong-secret, expired, wrong role}. A final test parses `routes/*.js` and **fails if a route is added without a row**, so new endpoints cannot silently ship untested.
* Behavioural specs run the real controllers against an in-memory database (`tests/helpers/fake-db.js`) and assert hand-computed numbers: shift hand-off (Morning → Midday → Evening), finalization chain, next-day propagation, aggregate/report maths, privilege rules, cascades, audit trail.
* `error-handling.spec.js` proves a 500 never leaks messages/stacks, and malformed JSON is a 400.
* `slack-events.spec.js` renders every catalogued Slack event and the end-of-day summary.

## 3. Findings fixed in this branch (each has regression tests)

| # | Sev | Finding | Fix |
|---|:---:|---|---|
| 1 | **High** | `POST /api/users/:id/reset-password` did not check the target. A regular admin could reset a **super admin's** password and take over the account (`PUT /api/users/:id` already blocked this). | Target looked up; 404 if missing, 403 if super admin and caller is not. |
| 2 | **High** | `GET /api/rates?date=…` returned raw rate rows to any logged-in user — **`purchase_price` leaked to salespeople** (violates CLAUDE.md §8.5; the default branch was protected, the dated branch was not). | Stripped for non-admins. Client `InventoryForm` made NaN-safe when the field is absent. |
| 3 | Med | `PUT /api/rates/:id` with only a new `effective_date` → Prisma error → **500** (prices were `undefined`). | New rate inherits the existing prices. |
| 4 | Med | Non-calendar dates such as `2026-02-31` were accepted and silently rolled to 3 March (reports, inventory save, rates, customer entries) — data filed under the wrong day. | `isRealCalendarDate` round-trip check in `validate.js`, used by `dateString`, `parseDateParam` and the reports validator. |
| 5 | Med | `effective_date` on create/update rate was an unvalidated string (`"garbage"` → 500). | Uses the strict `dateString` schema. |
| 6 | Low | Invalid date in `/daily/:date/shifts-summary`, `/range/aggregate`, `/lock/:date` (GET/POST/DELETE) → 500. | `parseDateParam` → 400. |
| 7 | Low | Malformed JSON body → 500 **and a Slack "server error" alert**. | Global handler: 400 (`entity.parse.failed`) / 413 (`entity.too.large`). |
| 8 | Low | `server/CLAUDE.md` documented the wrong evening column (`night_stock`; code uses `stock_3pm`) and an outdated test list. | Docs corrected; customer routes documented. |

## 4. Open findings — need your decision (not changed)

| Sev | Finding | Recommendation |
|:---:|---|---|
| ~~High~~ | **Dependency vulnerabilities — FIXED** with `npm audit fix` (lockfiles only): server 5 → 0; client production deps 4 high → 0. 7 dev-only client advisories (vite tooling) remain and need `--force` (major bumps); not applied. | Upgrade vite/eslint tooling separately. |
| Med | **Tokens outlive the account.** `verifyToken` only validates the JWT; a deactivated or demoted user (or a logged-out one — logout only clears the cookie) keeps access for up to 2 h. | Check `is_active`/role on each request (one cached lookup), or shorten the token life + refresh. |
| Med | **Negative stock quantities accepted** by `POST /api/inventory/daily` (`stock_received: -50` is stored and corrupts sold quantity/sales). | Reject negatives in `upsertInventory` (confirm no workflow relies on them). |
| Low | Login reveals that an inactive account exists (`Account is inactive` before the password check), and the unknown-user path skips `bcrypt.compare` (timing). | Return the generic message and run a dummy compare. |
| Low | Creating a **future-dated** rate retires today's rate from the "current" list (`is_current` flips immediately). Historical lookups are correct; `GET /api/rates` is misleading until the date arrives. | Decide whether `is_current` should respect `effective_date`. |
| Low | Lock/unlock shift endpoints don't verify the shift exists; a bad id yields the misleading *"Cannot delete: this record has associated data"* (FK P2003 mapping). | 404 when the shift is missing. |
| Low | Date arithmetic (`setDate`, `setHours`) uses server-local time on UTC-midnight dates (propagation, rate lookup). Correct only while the server runs in UTC (Render does). | Use UTC methods. |
| Low | Dead code: non-admin `userId` checks in the two aggregate endpoints (routes are admin-only) and the `role !== 'salesperson'` branch in `updateUser`. | Remove. |
| Low | Missing-field messages are zod's technical text (`Invalid input: expected string, received undefined`). | Add field names / custom messages. |
| Info | Customer-name uniqueness is check-then-insert (no partial unique index) — two simultaneous creates could both pass. | Add a partial unique index via a migration if it matters. |
| Info | Client: 16 `new Date()` uses outside `dateUtils.js` (9 files; CLAUDE.md §6.4); 27 pre-existing ESLint errors; JWT kept in `localStorage` (XSS-exposed; the httpOnly cookie is set but blocked cross-site). | Clean up incrementally; consider a CSP. |
| Info | A regular admin must send `role` when registering; omitting it is refused (default is only reachable by super admins). | Default to `salesperson` for regular admins. |

## 5. What the tests deliberately do not cover

* Real PostgreSQL behaviour (constraints, `SELECT … FOR UPDATE` row locking in the customer ledger, migrations). The suite mocks Prisma. Run `prisma migrate deploy` + a smoke test against the Supabase test DB for that.
* The React client (no unit/e2e tests exist).
* Rate-limiter thresholds and CORS origin filtering.

---

## 6. Client test suite & findings (branch `feature/client-tests`)

**Stack** (mirrors the dairy-distribution repo): Vitest + React Testing Library + jsdom, v8 coverage. CI job **"UI Tests + coverage gate (client)"** runs `npm run test:coverage` on every PR to `main` / `develop`.

| | Result |
|---|---:|
| Tests | **461** in 28 files (all pages, all components, API layer, auth context, route guards) |
| Coverage (stmts / branches / funcs / lines) | **96.1 / 88.6 / 92.1 / 97.6 %** |
| Gate (fails the PR below) | 92 / 82 / 86 / 93 % |

### Fixed while writing the tests (each has a regression test)

| Sev | Finding | Fix |
|:---:|---|---|
| Med | **Sales Breakdown:** every category after the first starts collapsed, but its toggle computed `!undefined ?? true`, so the **first click did nothing** (needed two clicks to expand). | Toggle starts from the category's real default state. |
| Med | **Server:** `GET /api/inventory/daily/:date/aggregate` excluded Midday's 3 PM intake from `total_intake`, so "Total Stock Received" on the Daily Sales Summary was short (43 shown vs 45 real in the test scenario; received − remaining ≠ sold). | `total_intake` now includes `intake_3pm`; server test asserts received − left = sold. |
| Med | **Settings → Password:** help text and `minLength` said **6** characters, the rule (client check and server) is **8**. | Both use `MIN_PASSWORD_LENGTH`. |
| Low | **Settings → Counter Layout** built "today" with `new Date().toISOString()` (UTC), so between 00:00 and 05:30 IST it showed *yesterday*. | Uses `getIndiaDate()`. |
| Low | **Audit Logs** had no labels for the customer-ledger actions/areas (raw `LEDGER_ENTRY_REVERSED`, `customer_ledger_entries`). | Friendly labels added. |
| Low | `InventoryForm` could show `NaN` profit when the API omits `purchase_price` (non-admin, after the rates fix). | NaN-safe. |

### Open — need your decision

| Sev | Finding | Recommendation |
|:---:|---|---|
| Med | **Unfilled night stock counts as sold.** A product with opening stock but no night stock entered yet shows *sold = opening* and inflates the running "My Shift Sales" total until the field is filled. | Treat blank night stock as "not counted yet", or warn before Save/Finalize. |
| Low | **Labels are not associated with inputs** (no `htmlFor`/`id`) in most forms, which breaks screen readers and click-to-focus (and CLAUDE.md §12). Tests use a `fieldByLabel` helper as a workaround. | Add `htmlFor`/`id` pairs. |
| Low | `InventoryForm`'s `isAggregated` mode is dead code (the summary page has its own table) and would show "—" for the 5 AM/12 PM columns because the aggregate payload shape differs. | Delete the mode. |
| Low | The Rates form caps the effective date at *today*, while the API allows future-dated rates. | Allow future dates in the UI if that is wanted. |
| Info | 15 remaining `new Date()` uses outside `dateUtils.js`; 26 pre-existing ESLint errors (down from 27). | Clean up incrementally; add a lint job once at zero. |
