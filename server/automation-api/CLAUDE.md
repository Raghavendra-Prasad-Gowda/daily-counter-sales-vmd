# API Automation — Engineering Contract

Black-box **API** tests for Daily Counter Sales VMD: **Playwright Test + TypeScript**, run against a **deployed**
backend and its **real database**. Nothing is mocked.

This folder lives inside `server/` because it tests the server, but it is a **separate project** with its own
`package.json`, `tsconfig.json` and lockfile. The Node app never imports it. How to run it and the spec list:
`README.md`. Mocked-spec ↔ live-spec map: `COVERAGE.md`. Repo-wide rules: root `CLAUDE.md`.
The companion UI suite is `client/automation-ui/` (`client/automation-ui/CLAUDE.md`).

Documentation: `docs/06-quality-and-testing.md` and `docs/07-ci-cd-and-release.md`.

## Relationship to `server/tests`

| | `server/tests/playwright` | `server/automation-api` (this) |
|---|---|---|
| Proves | code logic with a mocked Prisma | the deployed backend + real DB |
| Runs | every PR | after merge to `develop` (gate); `@smoke` after merge to `main` |
| Owns | unit logic, rate-limit exhaustion, MFA flows, Slack card shape, forged-token internals, races | **endpoint behaviour**: status codes, validation, role matrix, ledger balances, reports |

New endpoint behaviour gets a spec **here as well as** in `server/tests/playwright`. When a mocked spec is added,
removed or its tests move here, update `COVERAGE.md` in the same PR.

## Layout

```
server/automation-api/
├── playwright.config.ts      # one worker, no parallelism; grepInvert for @known-defect / @shared-state
├── global-setup.ts           # signs in once (admin, super admin, throwaway salesperson); stores the sessions
├── global-teardown.ts        # removes what the run created
├── src/
│   ├── env.ts                # every setting, from environment variables
│   ├── api.ts                # Api: the one place a request is built; retries a short 429 on credit entries
│   ├── dates.ts              # IST date helpers
│   ├── state.ts              # RunState shared between setup and specs
│   └── fixtures.ts           # anon, admin, superAdmin, sales, run, make.*, shiftUsers, day, dayOn, openDay, onCleanup
└── tests/*.spec.ts           # one file per area (see README.md → What it covers)
```

## Where it runs

| Workflow | Job | Tags | Notes |
|---|---|---|---|
| `pr-checks.yml` | automation type-check | — | `npx tsc --noEmit` only |
| `staging-pipeline.yml` | `api-automation` | everything except `@known-defect` and `@shared-state` | after the deploy wait; gates `Staging Verified` |
| `production-verify.yml` | smoke | `@smoke` | **read-only** against production |

## Rules

1. **Behaviour in specs, mechanics in `src/`.** A spec says what a user does or expects; requests, tokens and cleanup
   live in `src/`.
2. **Everything a test creates is `E2E-` named and removed afterwards**, pass or fail (`onCleanup`). Rows the API
   cannot delete (stock) are left on an isolated far-past day; products and users are deactivated.
3. **Assert on what the test created**, never on "the first item" or a total count: shared lists hold other data.
4. **Never sign in per test.** Use the fixtures. Login is limited to 20/hour/IP; a full run uses about 15.
5. **Respect rate limits.** Credit entries allow 20/minute per user (`Api` waits it out); never exhaust a limit on
   purpose.
6. **`@smoke` only on read-only tests**: it runs against production.
7. **`@shared-state`** for anything that changes state every user shares; it must skip itself when the state is not
   as needed and undo its change.
8. **`@known-defect`** for correct behaviour the API does not have yet. When the server is fixed, remove the tag so it
   joins the gate, and update `COVERAGE.md`.
9. **Accounts used by the suite must not have MFA.** This system has no PINs and no account lock-out; failed logins
   only spend the per-IP login budget, so keep deliberate failed sign-ins to a minimum.
10. **No MFA tests here.** MFA stays on the mocked suite.
11. Read configuration only through `src/env.ts`; never hard-code a URL or credential.
12. **Every branch of a changed endpoint is covered**: per role (allowed and refused), per validation rule and its
    boundary, per data state (not found, duplicate, in use, empty, locked). List what cannot be reached in `COVERAGE.md`.
13. **Never pick your own far-past date for a salesperson to write on.** Past days pile up locked (auto-lock on read, startup lock),
    so a bare random date is refused with 403 more often the older the database is. Use `day`, `dayOn(date)` or `openDay()`: they
    open the date first. A fixed date also meets the rows of earlier runs: use a random year (`farDate` in `business-regression`).
    A cleanup undo must not use a fixture client (`admin`, `sales`): those are closed before the undo actions run; create one.
14. **Assert the status of every setup request** (a save that was refused hides behind a later "expected 7, got null").

## Adding a spec

- Put it in the spec file for its area; create a new file only for a new area, then add it to the README table and
  `COVERAGE.md`.
- Reuse fixtures (`make.product()`, `make.customer()`, `day`, `shiftUsers`) before writing new setup.
- `npx tsc --noEmit` must pass before pushing. Run the area locally against a local or staging backend.
- When the server changes a route, status code or response field, update the specs **in the same PR**.

## Environment variables

| Variable | Notes |
|---|---|
| `API_BASE_URL` | backend origin (default `http://localhost:5001`) |
| `E2E_ADMIN_USERNAME` / `E2E_ADMIN_PASSWORD` | admin account, **no MFA**; required for anything authenticated |
| `E2E_SUPERADMIN_USERNAME` / `E2E_SUPERADMIN_PASSWORD` | super admin, **no MFA**; optional (without it about 90 tests skip). Reused as the admin when it is the same account |
| `E2E_ROOT_SUPERADMIN_USERNAME` | optional: the environment's `ROOT_SUPER_ADMIN_USERNAME`; enables the "cannot demote the root super admin" test |
| `E2E_STRICT` | `true` = a missing prerequisite fails instead of skipping |
| `E2E_INCLUDE_ALL` | `true` = also run `@known-defect` and `@shared-state` |
| `EXPECTED_COMMIT` | commit(s) `/health` may report, comma-separated (the pipeline passes the accepted build and the pushed SHA) |

## What NOT to Do
- Do not write to production: only `@smoke` tests may be pointed at it.
- Do not import server source files; test the HTTP surface only.
- Do not add per-test sign-ins, fixed sleeps or retries around writes.
- Do not commit `test-results/`, `playwright-report/` or `node_modules/`.
- Do not use real products, customers or salespeople as test data.
