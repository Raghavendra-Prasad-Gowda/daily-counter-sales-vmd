## What & why

<!-- What does this change, and why? Link the issue: Closes #123 -->

## Type

- [ ] Feature
- [ ] Bug fix
- [ ] Refactor / chore
- [ ] Docs / CI only

## Checklist (see CLAUDE.md §14)

- [ ] **Tests** written with the change (server `tests/playwright`, client `*.test.jsx`); both suites green with the coverage gate
- [ ] **Dates** — `dateUtils.js` helpers on the client, no bare `new Date()`
- [ ] **Access** — route-level `verifyToken` / `isAdmin`; `purchase_price` never reaches non-admins
- [ ] **Schema** — new Prisma migration (old ones untouched)
- [ ] **Docs** — `CLAUDE.md` files updated for API / structure changes
- [ ] **Automation** — `server/automation-api` / `client/automation-ui` updated for changed routes or screens

## Notes for the reviewer

<!-- Screenshots for UI changes, risky areas, follow-ups. Add the `no-auto-merge` label to hold the merge. -->
