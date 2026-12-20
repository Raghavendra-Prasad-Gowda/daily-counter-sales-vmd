# 🚀 CI/CD & release management

[⬅️ Documentation library](README.md) · [06](06-quality-and-testing.md)

```mermaid
flowchart LR
    PR[PR → develop] --> PC{pr-checks}
    PC -->|green| AM[auto-merge-develop]
    AM --> DEV[(develop)]
    DEV --> DEP[Render + Vercel auto-deploy]
    DEP --> SP[staging-pipeline<br/>wait → API → UI]
    SP --> RPR[release PR develop → main]
    RPR -->|approval + merge commit| MAIN[(main)]
    MAIN --> PV[production-verify<br/>@smoke → tag + release]
    SP & PV --> DASH[pipeline-dashboard → GitHub Pages]
```

| Workflow | Trigger | Does |
|---|---|---|
| `pr-checks` | PR | server and client tests with coverage, lint, build, `npm audit`, gitleaks, automation type-check |
| `auto-merge-develop` | `pr-checks` passes | merges the PR into `develop` (label `no-auto-merge` holds it) |
| `staging-pipeline` | merge to `develop` | waits for the deploy, API automation, UI automation, "Staging Verified", opens the release PR |
| `production-verify` | merge to `main` | waits for the deploy, read-only `@smoke`, tags and publishes the release |
| `pipeline-dashboard` | after each run, hourly, manual | publishes the dashboard to GitHub Pages |
| `codeql`, `labeler` | PR / push | static analysis, labels |

## Staging configuration

| Where | Name | Value |
|---|---|---|
| Repository variable | `STAGING_API_URL`, `PROD_API_URL` | backend origins |
| Environment `staging` secret | `E2E_ADMIN_USERNAME`, `E2E_ADMIN_PASSWORD` | admin **without MFA** |
| Environment `staging` secret | `E2E_SUPERADMIN_USERNAME`, `E2E_SUPERADMIN_PASSWORD` | super admin **without MFA** |
| Environment `staging` secret | `VERCEL_AUTOMATION_BYPASS_SECRET` | lets the UI suite past Vercel protection |
| Repository variable | `E2E_STRICT` | `true`: missing credentials fail the run instead of skipping tests |
| Render (staging service only) | `LOGIN_RATE_LIMIT`, `SALES_CREDIT_RATE_LIMIT` | `200`, `300` |

One-time setup and troubleshooting: [release-pipeline.md](release-pipeline.md).

Next: [08 — Contributing guide](08-contributing.md)
