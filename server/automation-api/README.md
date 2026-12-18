# API automation

Black-box API tests (Playwright Test + TypeScript) against a **deployed** backend. Not part of the
unit suite in `server/tests/` (those use a mocked Prisma and gate coverage).

```bash
cd server/automation-api
npm ci
API_BASE_URL=https://<testing-backend> npm test        # all specs
API_BASE_URL=https://<backend> npm test -- --grep @smoke   # read-only smoke subset (what production runs)
```

- `staging-pipeline.yml` runs every spec against the testing backend after each merge to `develop`.
- `production-verify.yml` runs only `@smoke` specs against production. **Smoke specs must never write data.**
- `EXPECTED_COMMIT` (set by the pipeline) makes the health spec assert the deployed commit.
- Reports: `test-results/results.json` (Slack card, dashboard) and `playwright-report/`.
