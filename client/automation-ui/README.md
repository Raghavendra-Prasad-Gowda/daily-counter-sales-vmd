# 🎭 UI automation

Black-box browser tests (Playwright Test + TypeScript) against a **deployed** frontend and its real backend and
database. Separate from the Vitest suite in `client/src` (which gates coverage). Rules: [CLAUDE.md](CLAUDE.md).
Vitest test → journey map: [COVERAGE.md](COVERAGE.md).

```bash
cd client/automation-ui
npm ci
npx playwright install chromium
WEB_BASE_URL=https://<staging-frontend> API_BASE_URL=https://<staging-backend> \
E2E_ADMIN_USERNAME=… E2E_ADMIN_PASSWORD=… E2E_SUPERADMIN_USERNAME=… E2E_SUPERADMIN_PASSWORD=… \
npm test
```

Without the admin variables only the signed-out journeys run (the rest skip; `E2E_STRICT=true` fails them instead).
Without a super admin the stock, reports and audit journeys skip.

## What it covers (80 journeys)

| Spec | Journeys |
|---|---|
| `health` (2) | login screen renders; a signed-out visitor is sent to `/login` |
| `auth` (10) | an unknown address lands on login; sign in through the form, survive a reload, log out (with confirmation); wrong password message stays and clears on typing; user menu; navigation per role (admin, super admin, salesperson) and the routes each is bounced from |
| `catalog` (10) | categories: create / edit / archive, duplicate name, archived category hides its products; products: create with unit / type, search, edit, archive; rates: add, margin, edit, delete, past dates for super admin only |
| `users` (7) | create a salesperson on a shift, search by mobile, edit shift, deactivate, reset password (then signs in with it), delete, refusal for a user with history, role options for admin vs super admin, creating an admin |
| `settings` (5) | profile update persists, salesperson cannot change the username, cancel, password rules and server refusals, change and restore a password, admin / super-admin tabs |
| `customers` (8) | add a customer, duplicate-name warning, mobile validation, search and balance chips, today's credit / recovery, delete refused while owing then settle / delete / restore, reorder and save |
| `ledger` (9) | credit with products and quantities, payments with 50% / 75% / Full, payment modes, excess payment kept as advance, edit credit / payment, delete with confirmation, refused delete, column filters, deep link |
| `sales-credit` (8) | bulk credit entry for several customers; salesperson records credit and payment, then edits and deletes their own, advance, locked date refused / open date saves; today's credit lock (`@shared-state`) |
| `credit-summaries` (8) | admin Daily Summary with views, past quiet day, Aggregated Credit per salesperson with totals and search, salesperson Daily Summary, salesperson My Credit Report (month so far, own entries) and its admin refusal, admin Customer Credit Report (month so far, per-salesperson summary, filter by row) |
| `inventory` (6) | Morning enters stock, row maths and persistence; negative sale shown, negative quantity flagged in red but saved; finalise chain Morning → Midday → Evening with opening stock handed on; day locked by admin is read-only; admin locks day and shift stock / credit separately |
| `sales-reports` (6) | the Dashboard link opens Reports on its day; one finalised day read back on Aggregated Sales, Sales Breakdown, Counter Sales Report (day and range), Salesperson Report and the Dashboard (admin vs salesperson) |
| `audit` (1) | super admin finds a customer creation by user and action, sees its new values; an empty day |

| What | Detail |
|---|---|
| Runs | `staging-pipeline.yml` runs it after the API suite on every merge to `develop` |
| Test data | everything is `E2E-` named and removed; stock lives on a far-past day of its own |
| Sign-ins | about 8 per run (sessions are reused; see CLAUDE.md) |
| Protected frontends | `VERCEL_BYPASS_SECRET` (optional) lets the browser past Vercel Deployment Protection |
| Reports | `test-results/results.json` (Slack card, dashboard) and `playwright-report/` |
| Type-check | `npm run typecheck` |

Companion suite: [server/automation-api](../../server/automation-api/README.md).
