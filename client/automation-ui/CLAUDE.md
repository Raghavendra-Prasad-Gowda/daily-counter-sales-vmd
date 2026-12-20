# UI Automation — Engineering Contract

Black-box browser tests for Daily Counter Sales VMD: **Playwright Test + TypeScript**, run against a **deployed**
environment. Real browser → real frontend (Vercel) → real API (Render) → real database. Nothing is mocked.

This folder lives inside `client/` because it tests the client, but it is a **separate project** with its own
`package.json`, `tsconfig.json` and lockfile. It is not imported by, built with, linted with or tested with the React
app (`client/vite.config.js` Vitest `exclude` and `client/eslint.config.js` keep it out — keep those exclusions).
How to run it: `README.md`. Repo-wide rules: root `CLAUDE.md`. The companion API suite is `server/automation-api/`
(`server/automation-api/CLAUDE.md`).

## Layout

```
client/automation-ui/
├── playwright.config.ts   # one worker; grepInvert @shared-state; JSON report feeds the Slack card and job summary
├── global-setup.ts        # signs in once per role through the API (admin, super admin, a throwaway salesperson)
├── global-teardown.ts     # removes the run's salesperson and the stored sessions
├── src/
│   ├── env.ts             # every setting, from environment variables
│   ├── api.ts             # Api: arranges and removes data through the backend (never used to assert)
│   ├── browser.ts         # signed-in browser contexts (session injected into localStorage) + Vercel bypass
│   ├── dates.ts           # India-time date helpers
│   ├── state.ts           # RunState shared between setup and specs (.auth/, gitignored)
│   ├── fixtures.ts        # adminPage / superPage / salesPage, *Api, make.*, shiftUsers, day, onCleanup
│   └── pages/             # page objects: every selector lives here
└── tests/*.spec.ts        # one file per user flow (see README.md)
```

**Signing in.** The app restores a session from `localStorage` (`token` + `user`), so `global-setup.ts` signs in once
per role through the API and every page starts from that stored state. Only `auth.spec.ts` uses the login form (one
good and one wrong password). A full run uses about 8 sign-ins.

**Stock journeys** use the `day` fixture: a far-past date of their own (10–100 years back), their own product with a
rate backdated by the super admin (bought ₹10, sold ₹15), and one salesperson per shift (`shiftUsers`, created once
per worker). The day is locked and then unlocked by the admin first, because a past day locks itself the moment
anyone looks it up; cleanup releases the day and every shift lock. Expected figures are worked out in the spec from
what it typed.

## Where it runs

| Where | What | Command |
|---|---|---|
| `pr-checks.yml` | type-check only | `npm ci && npm run typecheck` |
| `staging-pipeline.yml` → `ui-automation` | full suite against staging, after the API suite passes | `npx playwright install --with-deps chromium && npm test` |
| production | **never**: there is no read-only production UI account | — |

CI uploads `playwright-report/` and `test-results/` as the `ui-e2e-report` artifact; `test-results/results.json`
feeds the Slack card and the job summary. Do not rename those paths without updating the workflow and
`.github/scripts/`.

## Rules

1. **Selectors live in page objects, behaviour in specs.** Prefer `getByRole` / `getByLabel` / visible text over CSS.
2. **Everything a test creates is named `E2E-<unique>` and removed afterwards**, pass or fail. Arrange data through the
   API; act and assert in the browser.
3. **Assert persistence, not just React state**: reload and re-check after a save.
4. **Never sign in per test.** Login is limited to 20/hour/IP and the API suite uses the same budget. Reuse one
   signed-in state per role.
5. **The accounts must not have MFA.** This system has no PINs and no account lock-out.
6. **Never run write tests against production.**
7. **Expected numbers are computed from what you seeded**, never read back from the screen under test.
8. **No fixed sleeps.** Use web-first `expect`, `waitForResponse` set up before the click, and `expect.poll`.
9. Read configuration only from environment variables; credentials are read lazily so signed-out specs need none.
10. Keep `@playwright/test` pinned to an exact version; `npm run typecheck` must pass before pushing.
11. **Every new user-facing flow gets a journey here in the same PR**: the happy path plus the refusal that matters
    (duplicate, locked, wrong role).
12. **`@shared-state`** marks a journey that changes state every user shares (today's locks); it is skipped unless
    `E2E_INCLUDE_ALL=true` and must undo its change.
13. **A Vitest test moves here, it does not stay twice.** When a journey covers what a mocked page test asserted,
    delete the mocked test and update `COVERAGE.md`. Vitest keeps what a live run cannot give: failure / loading /
    empty states, races, timers and debounce, MFA, browser quirks (iPad future dates), pure units.

## Environment variables

| Variable | Notes |
|---|---|
| `WEB_BASE_URL` | frontend origin, no trailing slash (default `http://localhost:5173`) |
| `VERCEL_BYPASS_SECRET` | "Protection Bypass for Automation" secret, only if the frontend is protected |
| `CHROMIUM_PATH` | use an installed Chromium instead of the downloaded one |
| `CI` | set by CI: enables `forbidOnly` and one retry |
| `API_BASE_URL` | backend origin the frontend talks to (default `http://localhost:5001`); data is arranged and removed there |
| `E2E_ADMIN_USERNAME` / `E2E_ADMIN_PASSWORD` | admin, **no MFA**; every signed-in journey needs it |
| `E2E_SUPERADMIN_USERNAME` / `E2E_SUPERADMIN_PASSWORD` | optional super admin, **no MFA**: stock journeys (backdated rate), audit logs, creating admins. Reused as the admin when it is the same account |
| `E2E_STRICT` | `true` = a missing prerequisite fails instead of skipping |
| `E2E_INCLUDE_ALL` | `true` = also run `@shared-state` journeys (they change something every user shares, e.g. today's shift credit lock) |

## What NOT to Do
- Do not import from `client/src`: test the deployed app as a user would.
- Do not commit `test-results/` or `playwright-report/`.
- Do not hard-code URLs, usernames or passwords.
- Do not leave `test.only` in a spec (`forbidOnly` fails CI).
