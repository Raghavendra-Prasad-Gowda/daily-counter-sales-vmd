# 🟩 Server — Express API

Node.js · Express 5 · Prisma · PostgreSQL. Binding rules: [CLAUDE.md](CLAUDE.md) (routes, middleware, errors,
validation). System docs: [../docs/README.md](../docs/README.md).

## Run it

```bash
cd server
npm install
# create server/.env (see below)
npx prisma migrate deploy
node prisma/seed.js        # 41 dairy products
npm start                  # http://localhost:5001
```

| Variable | Required | Purpose |
|---|:---:|---|
| `DATABASE_URL` | ✅ | Prisma connection string (pooled) |
| `DIRECT_URL` | ✅ | Direct connection for migrations |
| `JWT_SECRET` | ✅ | Signing key, 20+ characters |
| `CLIENT_URL` | ✅ | Comma-separated CORS origins |
| `NODE_ENV` | ✅ | `development` or `production` |
| `ROOT_SUPER_ADMIN_USERNAME` / `_PASSWORD` | ✅ | Super admin seeded on every startup |
| `PORT` | | Default 5001 |
| `LOKI_URL`, `LOKI_USER`, `LOKI_TOKEN`, `LOKI_ENV` | | Optional [Grafana Loki](../docs/grafana/README.md) log shipping |
| `SLACK_ERROR_ALERTS_ENABLED`, `SLACK_ALERT_WEBHOOK_URL` (or `SLACK_WEBHOOK_URL`), `GRAFANA_DASHBOARD_URL` | | Slack alert cards, off unless the first is exactly `true` and a webhook is set |
| `LOGIN_RATE_LIMIT`, `SALES_CREDIT_RATE_LIMIT` | | **Staging only**: raise the login (20/hour/IP) and credit-entry (20/minute/user) limits for automation. Leave unset in production |

## Scripts

| Command | Does |
|---|---|
| `npm test` | Mocked API specs (Playwright, mocked Prisma), one worker |
| `npm run test:coverage` | Same, with the c8 coverage gate used in CI |
| `npm run build` | `prisma generate` + writes `version.json` |
| `npm run start:prod` | Applies migrations, then starts |

## Layout

```
server/
├── app.js · index.js        # middleware stack, error handler · startup and graceful shutdown
├── routes/ · controllers/   # thin routes · business logic (asyncHandler + AppError)
├── services/ · utils/       # shared helpers, Zod schemas (validate.js), ratesHelper, calculations
├── middleware/ · lib/       # auth guards · Prisma singleton
├── prisma/                  # schema, migrations (never edit), seed
├── tests/playwright/        # mocked API specs
└── automation-api/          # live API suite → README.md
```

## Behaviour worth knowing

- Stock quantities are blank (0) or a number within ±9,999,999 (negatives are accepted); anything else, and unknown products, are 400.
- Impossible or unreadable dates in a path or query are 400.
- Active product names are unique (case-insensitive); the check is in the controller, not the database.
- Rates are read through `getRatesMapForDate()`; `purchase_price` never reaches a non-admin.
- There is no account lock-out; brute force is limited by per-endpoint rate limiters.
