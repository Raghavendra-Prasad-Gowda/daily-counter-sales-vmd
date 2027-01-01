# 🔐 Security model

[⬅️ Documentation library](README.md) · [04](04-business-workflows.md)

| Control | Detail |
|---|---|
| Authentication | JWT in an httpOnly cookie or `Authorization: Bearer`; every request re-checks that the account is still active with the same role (and the super-admin flag), so deactivation, role changes and demotion take effect at once |
| MFA | Optional TOTP for admins; a super admin can require it for other admins; salespeople never use MFA |
| Authorisation | Role guards on the route: `[verifyToken, isAdmin]`, `isSuperAdmin`, `isSalesperson` |
| Passwords | bcrypt, 10 rounds; never logged |
| Input | Zod at the boundary, always 400 on failure; Prisma only, no raw SQL with user input |
| Data minimisation | `purchase_price` and profit are removed for non-admins |
| CORS | Only origins in `CLIENT_URL` |
| Rate limits | See below |
| Audit | Destructive and financial changes write an `AuditLog` row |
| Super-admin protection | A super admin can never be deleted, and must be demoted before deactivation; the root super admin and yourself cannot be demoted |

## Rate limits

| Limit | Default | Override (staging only) |
|---|---|---|
| All `/api` requests | 5000 / 15 min / IP | — |
| `POST /api/auth/login` | **20 / hour / IP** | `LOGIN_RATE_LIMIT` |
| Salesperson credit entries | **20 / minute / user** | `SALES_CREDIT_RATE_LIMIT` |
| MFA code guesses, password resets | see `server/routes/*.routes.js` | — |

The override variables fall back to the default when unset, non-numeric, zero or negative. **Leave them unset in
production.**

## Test accounts

Automation accounts must not use MFA. This system has no PINs and no account lock-out, so the live suites cannot
lock anyone out; failed logins only spend the per-IP login budget.

Next: [06 — Quality & testing strategy](06-quality-and-testing.md)

## Data sent to Slack

With alerts on, cards carry usernames, customer names, amounts and request and response bodies (secrets and mobile numbers masked by `server/utils/maskBody.js`). Keep the channel private. The crash beacon `POST /api/errors/client` is public by design, limited to 30 an hour, validated and escaped.
