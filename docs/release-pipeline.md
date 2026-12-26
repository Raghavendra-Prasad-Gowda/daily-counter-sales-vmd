# Release Pipeline — Setup & Troubleshooting

Operator runbook: what the pipeline does, the one-time setup that cannot be done from code, and troubleshooting.

```
feat/xyz ──PR──▶ pr-checks ──all green──▶ auto-merge-develop ──▶ develop
develop ──auto-deploy──▶ Render + Vercel TESTING
        └─▶ staging-pipeline: wait for deploy → API automation → UI automation → "Staging Verified"
                              → open/update release PR  release/next → main  (develop + main + version bump)
release PR ──human approves, merge commit──▶ main ──auto-deploy──▶ Render + Vercel PRODUCTION
        └─▶ production-verify-and-release: wait for deploy → read-only @smoke API tests → tag vX.Y.Z + GitHub Release
```

Render and Vercel deploy by themselves (auto-deploy on push). The workflows never deploy; they wait for the
deploy, then test it.

## Files

| File | Purpose |
|---|---|
| `.github/workflows/pr-checks.yml` | PR gate: server tests + coverage, client tests + coverage, lint, build, `npm audit`, gitleaks, automation typecheck |
| `.github/workflows/auto-merge-develop.yml` | Merges a PR into `develop` once every `pr-checks` job passed |
| `.github/workflows/staging-pipeline.yml` | After a merge to `develop`: wait → API → UI → `Staging Verified` → release PR → Slack cards |
| `.github/workflows/production-verify.yml` | After a merge to `main`: wait → `@smoke` → tag + GitHub Release |
| `.github/workflows/pipeline-dashboard.yml` | Publishes `dashboard/index.html` + fresh `data.json` to GitHub Pages (needs Pages) |
| `.github/workflows/codeql.yml`, `labeler.yml` | CodeQL SAST (Settings → Advanced Security → CodeQL → Advanced); PR labels from branch name / paths |
| `.github/scripts/` | `wait-for-backend.sh`, `wait-for-vercel.sh`, `next-version.sh`, Slack card + job summary + dashboard data builders |
| `server/automation-api/` | Playwright API suite against the deployed backend (starter: `/health`) |
| `client/automation-ui/` | Playwright UI suite against the deployed frontend (starter: login screen renders) |

Adding tests later = adding `*.spec.ts` files to the two automation folders. Tag read-only API specs `@smoke`
(production runs only those, and they must never write data).

## One-time setup (cannot be done from code)

1. **Default branch** → `develop` (Settings → General). Turn on *Automatically delete head branches*.
2. **Actions** → Settings → Actions → General → Workflow permissions: allow Actions to create and approve PRs
   (only needed without the GitHub App below).
3. **Branch rules** (Settings → Rules, if the plan offers them): `develop` requires a PR and the `pr-checks` jobs;
   `main` requires a PR, 1 approval, Code Owners review and the `Staging Verified` status. The release PR skips the
   `pr-checks` jobs (each has an `if:` guard). To require `Staging Verified` it must have been reported once, so
   merge something to `develop` first.
4. **GitHub App for release PRs and merges** (recommended): a PR or merge made with the default `GITHUB_TOKEN` does
   not trigger other workflows. Create an App with **Pull requests**, **Contents** and **Workflows** read & write,
   install it on this repo, and add secrets `RELEASE_BOT_APP_ID` and `RELEASE_BOT_PRIVATE_KEY`. Without it,
   auto-merge starts `staging-pipeline` itself, but the release PR will not run `pr-checks`.
5. **GitHub Environment `staging`** (Settings → Environments). Secrets `E2E_ADMIN_USERNAME` / `E2E_ADMIN_PASSWORD`
   (an **admin without MFA** on the testing app, dedicated to automation; the API suite creates its own throwaway
   salesperson) and optionally `E2E_SUPERADMIN_USERNAME` / `E2E_SUPERADMIN_PASSWORD` (a super admin without MFA).
   Without the admin secrets every authenticated API scenario skips; once they exist set the repository variable
   `E2E_STRICT=true` so a missing prerequisite fails the run. Also `VERCEL_AUTOMATION_BYPASS_SECRET` (Vercel project
   `daily-counter-sales-vmd-testing` → Settings → Deployment Protection → Protection Bypass for Automation; the
   projects currently have Vercel SSO protection on). Optional secret `SLACK_WEBHOOK_URL` (repo or `staging`):
   one card per suite on every staging run.
6. **Repository variables** — the Render URLs are guesses until set:
   `STAGING_API_URL`, `PROD_API_URL` (defaults `https://daily-counter-sales-vmd-testing.onrender.com` and
   `https://daily-counter-sales-vmd.onrender.com`), and if needed `STAGING_WEB_URL`, `PROD_WEB_URL`,
   `STAGING_VERCEL_PROJECT`, `PROD_VERCEL_PROJECT` (defaults: `daily-counter-sales-vmd-testing.vercel.app`,
   `vikas-milk-dairy.vercel.app`, `daily-counter-sales-vmd-testing`, `daily-counter-sales-vmd`).
7. **Render / Vercel wiring**: the testing backend and `daily-counter-sales-vmd-testing` deploy `develop`; the
   production backend and `daily-counter-sales-vmd` deploy `main`. The Render root directory is `server/`.
   The `/health` endpoint reports `commit`, which `wait-for-backend.sh` compares with the pushed SHA.
   It waits up to `GRACE_SECONDS` (default 10 min) for that exact commit; only then does it accept an older build
   whose `server/` code is identical. Render can roll out a commit that touched no `server/` file, and a deploy that
   lands mid-run restarts the server, and a run that crosses 1 AM India has its unlocked far-past test days closed again
   (stock saves start returning 403). `wait-for-vercel.sh` likewise accepts an older frontend only when `client/` is identical, never on an HTTP 200 alone; Render and Vercel are awaited in parallel jobs. The smoke test accepts either the accepted build or the pushed SHA.
8. **Dashboard** (optional): Settings → Pages → Source = GitHub Actions (needs a public repo or a plan with Pages),
   then run `pipeline-dashboard` once. Skip it and the workflow just fails harmlessly.
9. **Code scanning / dependency graph** (optional): CodeQL (`codeql.yml`) needs code scanning enabled (Settings → Advanced Security → CodeQL → Set up → Advanced) or it
   fails on every run. `dependency-review` was left out because it needs GitHub Advanced Security on a private repo. `npm audit` and gitleaks cover the same ground (`npm audit` covers known vulnerabilities).

## Daily flow

1. `git checkout -b feat/my-change origin/develop` → commit → push → PR into `develop`.
2. `pr-checks` pass → the PR merges itself. Add the `no-auto-merge` label to keep it for a manual merge.
3. Testing deploys; `staging-pipeline` runs. Red = open the run and download the report artifacts.
4. Green = a `Release vX.Y.Z: develop -> main` PR appears. Review, approve, **merge with a merge commit**.
5. Production deploys; `production-verify-and-release` smoke-tests it and publishes `vX.Y.Z`.

A newer merge to `develop` cancels a running staging run; `Staging Verified` is per commit.

## Hotfix

Branch from `main` (`hotfix/…`), PR into `main`. After it ships, open a PR `main → develop`.

## Troubleshooting

- **Staging stuck on "Waiting for backend"**: the Render service is not on the new commit — check its deploy log and
  that `STAGING_API_URL` is right. `/health` must return `commit`.
- **Timed out waiting for Vercel**: the GitHub deployment name does not end with the Vercel project name, or the build failed;
  set `STAGING_VERCEL_PROJECT`.
- **UI suite gets a Vercel login page**: set `VERCEL_AUTOMATION_BYPASS_SECRET` in the `staging` environment.
- **Auto-merge did nothing**: the PR is a draft, from a fork, not into `develop`, labelled `no-auto-merge`, or got new
  commits after the checks ran (the next run decides).
