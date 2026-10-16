# Test & Code Audit — Daily Counter Sales VMD

This audit expanded the API test suite and added a client test suite, then recorded what the new tests found. Production source was **not** modified. Bugs fixed on develop since the audit began now have live regression tests. Bugs still open keep a test that encodes the *desired* behaviour, marked `test.fixme`; flip it to `test` when you fix the bug.

## 1. Results

This branch was merged with `develop`, which had meanwhile gained its own client suite (Vitest) and a large API suite. Where both existed I kept develop's versions; this branch contributes the **server specs that don't overlap** with develop's, plus the audit.

| | Result after merge |
|---|---|
| **Server tests** (Playwright, mocked Prisma) | **835 passing**, 2 skipped (open bugs, `test.fixme`); **99.8%** lines / 92.1% branches |
| **Client tests** (Vitest + Testing Library) | **461 passing** (develop's suite); 97.6% lines / 88.6% branches |
| CI | server and client jobs, both with coverage gates (from develop) |

**Mutation spot-check** (before the merge): I deliberately broke nine pieces of production code (auto-lock hour, evening column mapping, `purchase_price` redaction, last-shift night-stock filter, super-admin claim, lock-time propagation, India timezone, 3PM stock maths, password clearing). All nine were caught.

### What is *not* covered
- **No real database.** All server tests mock Prisma, so SQL, unique constraints, migrations and true transaction rollback are not verified. A thin integration layer against a throwaway Postgres is the biggest remaining gap.
- No browser end-to-end tests (real navigation, cookies, Safari/ITP behaviour, printing).
- `server/index.js` (process bootstrap), `prisma/seed.js`, `scripts/copy-prod-data.js`, `config/logger.js`, `client/src/main.jsx`.

## 2. Findings (ordered by severity)

### High — security
1. ✅ **Fixed on develop** — **A regular admin can reset a super admin's password** (`POST /api/users/:id/reset-password`). The handler never checks the target, so any admin can take over the super-admin account and gain every privilege. Violates CLAUDE.md §4.5 / §8.9. *Fix:* load the target; if `is_super_admin && !req.user.is_super_admin` → 403. Test: `auth-users.spec.js` › "must not be able to reset a super admin's password".
2. ⚠️ **Still open** — **A super admin can demote or deactivate another super admin** (`PUT /api/users/:id` with `role: 'salesperson'` / `is_active: false`). CLAUDE.md §8.9 says no code path may do this. Test: `auth-users.spec.js` › "must not be demoted or deactivated".

### Medium — wrong results / broken flows
3. ✅ **Fixed on develop** — **Aggregate "Total Stock Received" understates by the midday 3PM stock.** `GET /api/inventory/daily/:date/aggregate` sums only each shift's own stock column into `total_intake`; `intake_3pm` is left out, so on the Daily Sales Summary *received − sold ≠ remaining* (example: shows 38 instead of 42 → apparent −2 instead of +2). `/range/aggregate` gets this right. Test: `inventory-logic.spec.js` › "total_intake includes the midday 3PM stock".
4. ✅ **Fixed on develop** — **Malformed JSON returns 500** (and pages Slack as `SERVER_ERROR`) instead of 400, because the global handler only knows operational and Prisma errors. Test: `app.spec.js` › "malformed JSON bodies should be a 400".
5. ⚠️ **Still open** — **Products without a `type` cannot be edited from the UI.** The edit form sends `type: null`; the schema (`z.string().optional()`) rejects null → 400. Tests: `catalog.spec.js` (server) and `Products.test.jsx` (client). *Fix:* allow `.nullable()` or omit null client-side.
6. ✅ **Fixed on develop** — **Sales Breakdown: a collapsed category needs two clicks to open.** `toggleCat` uses `!prev[...] ?? true`; `!x` is never nullish, so the first toggle re-collapses it (Vite and ESLint both flag this line). Test: `SalespersonBreakdown.test.jsx` › "opens on the first click".
7. **Invalid calendar dates are accepted** (`2025-02-30` is rolled over to 2 Mar by V8) by the report date validation and the `dateString` schema (regex only). Add a round-trip check (`toISOString().startsWith(value)`).
8. *(by inspection)* `PUT /api/rates/:id` with only `effective_date` creates a new rate with `undefined` prices → Prisma validation error → 500. The UI always sends prices, so it is API-only.

### Low — UX, consistency, hygiene
9. ✅ **Fixed on develop** — Settings → Password says "Minimum 6 characters" and uses `minLength={6}`, but the app and API require 8. Test: `Settings.test.jsx` › "hint … match the real minimum".
10. Archiving a category does not warn that it also archives all its products and their rates (CLAUDE.md requires the warning). Test: `Categories.test.jsx`.
11. Unknown URLs render a blank screen (no catch-all route). `App.test.jsx` has an `it.todo`.
12. Dashboard links to `/reports?date=…` but Reports ignores the parameter (always opens "yesterday").
13. ✅ **Fixed on develop** — Settings → Counter Layout uses `new Date().toISOString()` for "today" (UTC, breaks the India-date rule between 00:00–05:30 IST).
14. A regular admin editing another admin always gets 403: the edit form sends `role: 'admin'`, which the server treats as a promotion.
15. Every save posts the whole catalogue: the daily endpoint returns a row per rated product, so all of them land in `initialDbRowProductIds` and are re-sent (~44 upserts, zero rows for untouched products).
16. The server accepts negative stock quantities (the client only warns).
17. `register`: a regular admin who omits `role` gets 403 although the schema defaults it to `salesperson`.
18. Dead code: the `userId` 403 branches in `getAggregatedInventory` / `getRangeAggregatedInventory` (routes are admin-only), `users.controller` lines 67–68, and `InventoryForm`'s `isAggregated` mode (unused; its 5AM/12PM/3PM columns would always show "—").
19. `scripts/seed-super-admin.js` constructs its own `PrismaClient` (CLAUDE.md §7 forbids it).
20. ESLint reports 37 pre-existing problems in application code (27 errors, incl. the `??` bug, unused variables and `setState`-in-effect). Test files lint clean.

### Verified OK (now covered by tests)
- `purchase_price` / profit are redacted for non-admins in rates and reports.
- JWT handling: tampered, wrong-secret, expired, `alg: none` and malformed tokens → 401; cookie → bearer → `x-access-token` precedence.
- Login never reveals whether the username or the password was wrong; failures are audited; no hash or password ever appears in a response or audit record.
- CORS never reflects `*`; the login limiter blocks after 20 attempts; the global handler hides stack traces outside development.
- Lock + propagation and unlock + clear are single transactions; a propagation failure leaves no audit row.
- Auto-lock respects the India clock (1 AM cut-off, IST calendar day) and manual unlocks.
- Role guards (`isAdmin`, `isSuperAdmin`) on every documented route.

## 3. Suggested next steps
1. Fix #2 (super-admin demotion) and #5 (null product `type`); each has a `fixme` test ready to flip.
2. Review the remaining low-severity items (#7, #8, #10–#12, #14–#19).
3. Add a Postgres-backed integration job for the lock/propagation/unique-constraint paths.
4. Burn down the pre-existing lint errors, then add `npm run lint` to CI.
