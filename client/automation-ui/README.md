# 🎭 UI automation

Black-box browser tests (Playwright Test + TypeScript) against a **deployed** frontend. Separate from the Vitest
suite in `client/src` (which gates coverage). Rules: [CLAUDE.md](CLAUDE.md).

```bash
cd client/automation-ui
npm ci
npx playwright install chromium
WEB_BASE_URL=https://<staging-frontend> npm test
```

| What | Detail |
|---|---|
| Runs | `staging-pipeline.yml` runs it after the API suite on every merge to `develop` |
| Starter | `tests/health.spec.ts`: the login screen renders |
| Protected frontends | `VERCEL_BYPASS_SECRET` (optional) lets the browser past Vercel Deployment Protection |
| Reports | `test-results/results.json` (Slack card, dashboard) and `playwright-report/` |
| Type-check | `npm run typecheck` |

Companion suite: [server/automation-api](../../server/automation-api/README.md).
