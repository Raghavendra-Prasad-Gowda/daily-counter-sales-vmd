# 🤝 Contributing guide

[⬅️ Documentation library](README.md) · [07](07-ci-cd-and-release.md)

## Workflow

1. Branch from `origin/develop`: `feature/<short-description>` or `fix/<short-description>`.
2. Make the change **with its tests** in the same commit.
3. Run both suites with the coverage gate (below).
4. Open a PR into `develop` (never `main`). It merges itself once `pr-checks` is green.
5. Staging runs the live suites; a green run opens the release PR into `main`.

Commit subjects: imperative, present tense, at most 72 characters.

## Definition of done

- [ ] Tests written with the change: server `tests/playwright/*.spec.js` (plus an `access-control` row for a new route), client `*.test.jsx`, and a live spec in `server/automation-api`
- [ ] `cd server && npm run test:coverage` and `cd client && npm run test:coverage` pass
- [ ] `cd server/automation-api && npx tsc --noEmit` passes
- [ ] Existing assertions are never loosened or deleted to get green
- [ ] API contract changed → route table in `server/CLAUDE.md`; UI → `client/CLAUDE.md`; architecture → root `CLAUDE.md`
- [ ] Schema changed → a **new** Prisma migration (never edit an old one); note that `npx prisma migrate deploy` and `npx prisma generate` are required
- [ ] No `.env`, secrets or `console.log` in server code

Full rules: [CLAUDE.md](../CLAUDE.md) §5–§8 and §14.

Next: [09 — Glossary](09-glossary.md)
