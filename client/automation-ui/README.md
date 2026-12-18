# UI automation

Black-box browser tests (Playwright Test + TypeScript) against a **deployed** frontend. Separate from the
Vitest suite in `client/src` (which gates coverage).

```bash
cd client/automation-ui
npm ci
npx playwright install chromium
WEB_BASE_URL=https://<testing-frontend> npm test
```

- `staging-pipeline.yml` runs it after the API suite on every merge to `develop`.
- `VERCEL_BYPASS_SECRET` (optional) lets the browser past Vercel Deployment Protection.
- Reports: `test-results/results.json` (Slack card, dashboard) and `playwright-report/`.
