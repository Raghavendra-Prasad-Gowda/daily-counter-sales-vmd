# 🧪 Quality & testing strategy

[⬅️ Documentation library](README.md) · [05](05-security.md)

```mermaid
flowchart TB
    L[🎭 Live UI<br/>client/automation-ui] --> A[🧪 Live API<br/>server/automation-api]
    A --> M[🧩 Mocked API specs<br/>server/tests/playwright]
    M --> U[⚛️ Vitest component tests<br/>client/src]
```

| Layer | Tool | Runs | Proves |
|---|---|---|---|
| Client unit / component | Vitest + React Testing Library | every PR, coverage gate | only what a live UI run cannot give: failure / loading / empty states, races, timers and debounce, MFA, browser quirks, pure units |
| Server mocked API | Playwright against the real Express app with a mocked Prisma | every PR, coverage gate | only what a live API test cannot give: failure injection and rollback, frozen clock, startup scripts, MFA, rate limits, pure maths |
| Live API | Playwright + TypeScript against the deployed backend and its real database | after a merge to `develop`; `@smoke` after a merge to `main` | endpoint behaviour on the real system |
| Live UI | Playwright + TypeScript against the deployed frontend and its real API | after the API suite passes | user journeys: sign-in and navigation per role, catalog, users, customer credit, stock entry and locks, reports, audit |

## Gates

```bash
cd server && npm run test:coverage   # mocked specs + c8 gate
cd client && npm run test:coverage   # Vitest + coverage gate
cd server/automation-api && npx tsc --noEmit
cd client/automation-ui && npm run typecheck
```

## Live API suite tags

| Tag | Meaning |
|---|---|
| `@smoke` | Read-only; also runs on production |
| `@known-defect` | Correct behaviour the API does not have yet; excluded from the gate |
| `@shared-state` | Changes state every user shares; excluded from the gate |

## What stays mocked on purpose

Pure unit logic, Slack delivery (not card layout), startup scripts, MFA flows, rate-limit exhaustion, and failure injection
(a lock or rate write that fails and must roll back). A mocked test is kept only if it adds business value a live API test
cannot give; endpoint behaviour is a live test in `server/automation-api`, and the mocked coverage gate is never a reason to
keep or add a test. The map is in [`server/automation-api/COVERAGE.md`](../server/automation-api/COVERAGE.md).

The same rule holds on the client: happy-path page flows are live journeys in `client/automation-ui`, and a Vitest page
test stays only for what a live run cannot reach. The map is in
[`client/automation-ui/COVERAGE.md`](../client/automation-ui/COVERAGE.md).

Next: [07 — CI/CD & release management](07-ci-cd-and-release.md)
