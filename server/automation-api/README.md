# API automation (realtime)

Black-box API tests (Playwright Test + TypeScript) against a **deployed** backend and its **real database**.
Nothing is mocked. It proves what the mocked specs in `server/tests/playwright` cannot: the running system, its
real Postgres, real tokens and real role guards. It is a separate package: the Node app never imports it.

| | `server/tests/playwright` | `server/automation-api` (this) |
|---|---|---|
| Proves | code logic with a mocked Prisma | the deployed backend + real DB |
| Runs | every PR (coverage gate) | after merge to `develop` (gate); `@smoke` after merge to `main` |
| Owns | unit logic, rate-limit exhaustion, forged-token internals | endpoint behaviour: status codes, validation, role matrix, ledger balances, reports |

## Run it

```bash
cd server/automation-api
npm ci
export API_BASE_URL=http://localhost:5001            # backend origin, no /api
export E2E_ADMIN_USERNAME=... E2E_ADMIN_PASSWORD=... # an admin WITHOUT MFA
export E2E_SUPERADMIN_USERNAME=... E2E_SUPERADMIN_PASSWORD=...   # optional: a super admin WITHOUT MFA
export E2E_ROOT_SUPERADMIN_USERNAME=...                          # optional: the environment's ROOT_SUPER_ADMIN_USERNAME (enables the root-demotion test)

npm test                                  # the staging gate
npm test -- --grep @smoke                 # read-only, no credentials: what production runs
E2E_INCLUDE_ALL=true npm test             # also @known-defect and @shared-state
npm run typecheck                         # what PR CI runs
```

Without admin credentials only the credential-free specs run; the rest **skip**. Set `E2E_STRICT=true` to fail instead.
Login is limited to **20 attempts/hour/IP** and one run signs in about 10 times: do not loop the whole suite locally;
restart a local backend to reset the limiter.

## How it works

- `global-setup.ts` signs in once per role, creates one throwaway salesperson (`E2E-sp-<run>`) and stores the tokens in
  `.auth/state.json`. `global-teardown.ts` deletes that salesperson, or deactivates it when it has records.
- `src/fixtures.ts` gives every spec `anon`, `admin`, `superAdmin` and `sales` clients, and `make.category()`,
  `make.product()`, `make.customer()`, `make.salesperson()`. Everything a spec creates is `E2E-...` named and removed
  afterwards, pass or fail (undo actions run newest first). Categories and products cannot be hard-deleted, so they are
  deactivated.
- Dates are India time (`src/dates.ts`): the zone the backend validates in. Ledger specs use a throwaway customer.
- Locks are exercised on a date ~11 years ahead, so a leftover lock can never block real stock entry.

## Tags

| Tag | Meaning |
|---|---|
| `@smoke` | Read-only, needs no credentials, safe against production. **Never write data in a `@smoke` test.** |
| `@known-defect` | Documents an API bug that is not fixed yet (the test asserts the *correct* behaviour and fails today). Left out of the gate; remove the tag when the bug is fixed. |
| `@shared-state` | Changes state real users share (finalising a shift locks it for everyone on it). Left out of the gate; always cleans up. |

## What it covers

| Spec | Area |
|---|---|
| `smoke.spec.ts` | `/health` and its commit, no secrets in it, no-token / bad-token refusal, security headers, non-enumerable login |
| `auth.spec.ts` | sign-in, wrong password, validation, deactivated account, change password, register guard |
| `access-control.spec.ts` | the endpoint × role matrix: 32 admin-only, 5 super-admin-only, 4 salesperson-only, 10 any-user reads |
| `security.spec.ts` | forged / unsigned / expired tokens, no stack traces, CORS, SQL-looking input |
| `catalog.spec.ts` | categories, products (default rate, cascade, soft delete), rates (purchase price hidden from salespersons, backdating) |
| `users.spec.ts` | create / update / reset password / delete users, audit log (super admin), shifts, settings |
| `inventory.spec.ts` | a salesperson's daily stock entry, upsert, server-side price, future date, validation; admin aggregate, range and shifts summary |
| `locks.spec.ts` | day lock / unlock, shift stock/credit locks, scope validation; shift finalisation (`@shared-state`) |
| `inventory-flow.spec.ts` | a whole day Morning → Midday → Evening on a far-past date of its own (needs a super admin): opening stock hand-off, finalisation chain, locks, per-shift columns, next-day propagation |
| `customers.spec.ts` | customer CRUD rules, credit/payment ledger and running balance, advance, edit / delete / restore, statement, summaries |
| `catalog-rules.spec.ts` | category / product / rate rules: limits, reorder, soft delete, rate history and effective-date lookups |
| `reports-rules.spec.ts` | a full day worked out by hand through the daily, range and per-salesperson reports, plus date rules |
| `accounts-rules.spec.ts` | who may create / edit / demote / reset whom, own profile and password, app settings, audit log content and filters |
| `access-control-more.spec.ts` | the remaining routes in the guard tables, token handling |
| `auth-rules.spec.ts` | cookie and token shape, sign-in and sign-out audit (reuses global-setup's sign-in) |
| `inventory-logic.spec.ts` | two salespersons on one shift, unfinalised day view, multi-day range aggregate |
| `locks-rules.spec.ts` | day lock propagation and auto-lock, shift lock scopes |
| `customers-more.spec.ts` | customer list counts, ledger paging and filter edges, daily-summary edges (exact money, deleted customers), product quantities on credits, reorder rules |
| `sales-and-reports-more.spec.ts` | salesperson access re-checks, attribution and audit, a salesperson without a shift, report openings and uncategorised products |
| `edge-http.spec.ts` | rate-limit headers, every API prefix protected, public health, cookie-only authentication |
| `regression-gaps.spec.ts` | edge cases moved from the mocked suite: report filters and negative sold quantities, rate and catalog id checks, malformed or oversized bodies, sign-out cookie |
| `business-regression.spec.ts` | the scenarios a regression most often breaks: opening stock handed over on month end, year end and leap day; a three-day chain; next-day entries surviving lock / unlock / re-lock; re-finalising after an admin reopens a shift; the same request sent twice or at once (stock saves, Finalise, day lock, two salespersons, credit entries, payments); a deactivated salesperson's old token |
| `sales-credit-rules.spec.ts` | salesperson list and ledger, entry rules, credit locks, own-entries summary |
| `customers-rules.spec.ts` | customer credit rules: create/update/delete/restore, filters and paging, reorder, entry create/edit/delete limits, ledger filters, statement, report, daily summaries |
| `sales-credit.spec.ts` | the salesperson's customer credit: entries, strict body, no edit/delete, own-entries summary, split by salesperson |
| `reports.spec.ts` | daily and range reports, per-salesperson breakdown, profit hidden from salespersons |

### Defects found while writing the suite

All were fixed in the server and their specs are in the gate (see `COVERAGE.md` → Defects found): the impossible ledger date
(500), negative and non-numeric stock, the misleading unknown-product message, and duplicate product names. No
`@known-defect` test remains.

### Login budget

Login is limited to 20 requests per hour per IP, and failed ones count. One full run spends about 16 (17 with `E2E_ROOT_SUPERADMIN_USERNAME` set) (global setup 3, the
Midday and Evening salespersons 2, plain admin and demoted super admin 2, a second Morning salesperson 1, plus the sign-in
checks in `auth`, `security`, `smoke` and `users`). New scenarios should reuse `run.adminLogin` / `run.salesLogin` or an
existing token instead of signing in again. Scenarios that need a 21st request cannot be written here.

The customer-credit entry limit (20 a minute per salesperson) is handled by `Api`: a 429 on a sales-credit POST waits and retries.

### What the full-day flow leaves behind

`inventory-flow.spec.ts` works on a random date 10 to 100 years back, with its own product, so real days are never touched. It
unlocks every shift and the day afterwards, but the API cannot delete stock: each run leaves the throwaway salespersons'
stock rows, deactivated E2E users, and inert next-day opening rows (`opening_stock` null) on those old dates.

The mocked suite has 404 tests and this suite 418 (417 in the gate), so this is not a full conversion: see [COVERAGE.md](COVERAGE.md) for what
is covered, partly covered, still missing and kept mocked by design.

## Adding a spec

1. New `tests/<area>.spec.ts`, importing `test`/`expect` from `../src/fixtures`.
2. Create data only through `make.*` (or call `onCleanup` for your own undo); assert on your own rows, never on totals
   other users can change.
3. Tag read-only credential-free checks `@smoke`; never put a write in one.
4. Add a row to the table above. Update `server/CLAUDE.md` if you cover a new endpoint.
