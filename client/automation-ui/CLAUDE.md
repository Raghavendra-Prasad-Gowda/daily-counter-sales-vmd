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
├── playwright.config.ts   # one worker; JSON report feeds the Slack card, job summary and dashboard
└── tests/
    └── health.spec.ts     # starter: the login screen renders
```

As the suite grows, follow the structure of the API suite: `src/env.ts` for settings, `src/pages/` for page
objects (every selector lives there), `src/fixtures.ts` for the extended `test`, and one spec file per user flow.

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

## Environment variables

| Variable | Notes |
|---|---|
| `WEB_BASE_URL` | frontend origin, no trailing slash (default `http://localhost:5173`) |
| `VERCEL_BYPASS_SECRET` | "Protection Bypass for Automation" secret, only if the frontend is protected |
| `CHROMIUM_PATH` | use an installed Chromium instead of the downloaded one |
| `CI` | set by CI: enables `forbidOnly` and one retry |
| `E2E_ADMIN_USERNAME` / `E2E_ADMIN_PASSWORD`, `API_BASE_URL` | used once journeys sign in or arrange data through the API |

## What NOT to Do
- Do not import from `client/src`: test the deployed app as a user would.
- Do not commit `test-results/` or `playwright-report/`.
- Do not hard-code URLs, usernames or passwords.
- Do not leave `test.only` in a spec (`forbidOnly` fails CI).
