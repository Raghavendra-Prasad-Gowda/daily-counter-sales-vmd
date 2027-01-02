# CLAUDE.md — Daily Counter Sales VMD

> **Engineering Standard:** This document defines the authoritative engineering contract for this codebase.
> All code changes, refactors, and new features MUST comply with every section below.
> When in doubt, ask — do not guess, do not deviate.

---

## 1. System Overview

**Daily Counter Sales VMD** is a production dairy inventory management system used by salespersons and administrators to track stock levels across three daily shifts (Morning 5 AM, Midday 12 PM, Evening). The system manages product master data, purchase/selling rates with full history, daily stock entries per salesperson, shift finalization workflows, financial reporting, and a full audit trail.

**Live deployment:**
- Frontend → Vercel (React 19 + Vite)
- Backend → Render (Node.js/Express 5)
- Database → Supabase (PostgreSQL)

---

## 2. Tech Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| Frontend | React | 19 |
| Build Tool | Vite | Latest |
| Styling | Tailwind CSS | Latest |
| Routing | React Router | 7 |
| HTTP Client | Axios | Latest |
| Backend | Node.js + Express | Express 5 |
| ORM | Prisma | Latest |
| Database | PostgreSQL | (Supabase) |
| Authentication | JWT (httpOnly cookies + Bearer header); optional TOTP MFA for admins (otplib + qrcode) | — |
| Input Validation | Zod | Latest |
| Testing | Playwright (server, live API and UI suites), Vitest + React Testing Library (client) | — |
| Logging | Winston (+ Morgan request log; optional Grafana Loki shipping) | — |
| Drag-and-drop | @dnd-kit/core, @dnd-kit/sortable | — |

---

## 3. Repository Structure

```
daily-counter-sales-vmd/
├── CLAUDE.md                          # This file — root engineering contract
├── README.md · docker-compose.yml · docs/ (system docs + grafana/ dashboard)
├── .github/                           # workflows + pipeline scripts (docs/release-pipeline.md)
│
├── server/                            # Node.js/Express 5 backend (port 5001)
│   ├── CLAUDE.md                      # Backend engineering contract
│   ├── app.js · index.js              # Middleware + routes + error handler · start-up, SIGTERM shutdown
│   ├── controllers/                   # 16 files: audit-logs, auth, categories, client-errors, customers,
│   │                                  # inventory, inventory-lock, mfa, products, rates, reports, sales-credit,
│   │                                  # settings, shift, shift-lock, users
│   ├── routes/                        # 15 thin route files (incl. client-errors, mfa, customers, sales-credit)
│   ├── services/                      # autoLock, bulkEntry, creditReport, customerLedger, customerList,
│   │                                  # dailySummary, dailyTotals, mfa, openingStock, salesReport,
│   │                                  # shiftStock, stockEntry, stockView
│   ├── middleware/                    # auth.middleware, csrf.middleware, asyncHandler
│   ├── utils/                         # validate, indiaDate, AppError, constants, calculations, ratesHelper,
│   │                                  # customerLedger, ledgerFilters, pagination, auditLog, auditLine,
│   │                                  # errorAlerts, riskAlerts, slack, maskBody, mfaCrypto, rateLimitConfig, version
│   ├── config/                        # logger, crashLogging, requestLog (morgan), runtimeStats, lokiTransport
│   ├── lib/prisma.js                  # Singleton Prisma client — ALWAYS use this
│   ├── prisma/                        # schema.prisma (13 models), migrations/ (never edit), seed.js (41 products)
│   ├── scripts/                       # seed-super-admin, lock-previous-dates, write-version, copy-prod-data
│   ├── tests/playwright/              # 21 mocked-Prisma specs (server/CLAUDE.md §13)
│   └── automation-api/                # Live API suite (own CLAUDE.md)
│
└── client/                            # React 19 frontend (port 5173)
    ├── CLAUDE.md                      # Frontend engineering contract
    ├── src/
    │   ├── App.jsx · main.jsx         # Route tree and guards · entry point
    │   ├── VersionChecker.jsx         # Prompts a reload when a newer build is deployed
    │   ├── context/AuthContext.jsx    # Global auth state — useAuth()
    │   ├── api/axios.js               # Shared Axios instance with JWT interceptors
    │   ├── pages/                     # Route-level pages (client/CLAUDE.md §2)
    │   ├── components/                # Shared UI, plus one folder of parts per screen
    │   ├── hooks/                     # State shared by several effects (stock sheet, sheet locks, report loading)
    │   └── utils/                     # dateUtils (India time — ALWAYS), sheetFormat, balance, ledgerFilters, creditLock, ...
    └── automation-ui/                 # Live UI suite (own CLAUDE.md)
```

---

## 4. Domain Model — Critical Concepts

Understanding these concepts is mandatory before modifying any code.

### 4.1 Shifts
Three shifts run daily. Each shift has a `display_order` (1 = Morning, 2 = Midday, 3+ = Evening) and an `is_last_shift` flag (only Evening = `true`). Each salesperson belongs to exactly one shift.

| Shift | display_order | is_last_shift | Writes DB Column | Special Behavior |
|-------|:---:|:---:|---|---|
| Morning (5 AM) | 1 | false | `stock_5am` | First shift; opening stock from previous night |
| Midday (12 PM) | 2 | false | `stock_12pm` + `stock_3pm` | Also records 3PM received + route returns |
| Evening | 3+ | true | `night_stock` | Final shift; `night_stock` propagates to next day |

### 4.2 Stock Flow per Day
```
total_stock = opening_stock + stock_5am + stock_12pm + stock_3pm + route_return
remaining   = total_stock - night_stock   (quantity sold)
```

### 4.3 Opening Stock Propagation
When a day is locked (`POST /api/inventory/lock/:date`), the system:
1. Reads each last-shift user's `night_stock` per product
2. Sums them up per product
3. Creates system rows (`is_system_row = true`, `created_by = SYSTEM_USER_ID = 1`) for the **next day** with `opening_stock = sum`

This is atomic with the lock operation — both succeed or both roll back.

### 4.4 Shift Finalization Chain
- A salesperson can only finalize their shift if all previous shifts are locked first
- `is_last_shift = true` shift finalizing also triggers opening stock propagation
- Shift locks (`ShiftLock`) and day locks (`InventoryLock`) are separate concerns

### 4.5 Roles
| Role | Access |
|------|--------|
| `salesperson` | View/edit own shift data only |
| `admin` | Full access to all shifts, users, reports, settings |
| `super_admin` | `admin` + can create other admins, backdate rates, override protected records |

Only a super admin can edit, reset the password of, or delete another admin's account.

`is_super_admin` is a boolean flag on the User model, used alongside `role`. Super admins are created/promoted through the API's `super_admin` request role (stored as `admin` + flag). Another super admin can demote one to `admin` (`PUT /api/users/:id` with `role: 'admin'`) — never yourself, never the root super admin named by `ROOT_SUPER_ADMIN_USERNAME`, and never straight to `salesperson`. Only `admin + is_super_admin = true` gets super-admin privileges. An active super admin cannot be deactivated until demoted. `verifyToken` re-checks on every request that the account is active with the token's role (and still holds the flag), so deactivation, role changes and demotion take effect at once rather than when the token expires. Each token also carries the account's `token_version`, raised on every password change, reset or new `ROOT_SUPER_ADMIN_PASSWORD`, so a new password ends all other sessions; the request that changed your own password answers with a replacement `accessToken`.

### 4.5a MFA
Admins can use TOTP (authenticator app) two-factor login. A super admin enrols themselves (Settings → Security) and can **require** MFA on other admins (Users page); a required admin who isn't enrolled must enrol at their next login before any session is issued. Salespersons never use MFA. Login pauses with a short-lived pending token that `verifyToken` rejects; see `server/CLAUDE.md` (Auth routes) for the flow. Files: `server/services/mfaService.js`, `server/utils/mfaCrypto.js`, `server/controllers/mfa.controller.js`, `server/routes/mfa.routes.js`, `client/src/components/MfaSettings.jsx`.

### 4.6 Rate History
`RateSheet` records are **immutable historical records**. Changing an `effective_date` creates a new entry rather than updating in place. `is_current = true` marks the active rate (a future-dated one is also `is_current` but not in force until its day). Use `getRatesMapForDate(date)` from `server/utils/ratesHelper.js` — never query rates directly in reports/aggregation.

---

## 5. Engineering Principles

All contributors — human or AI — MUST apply these principles to every change.

### 5.1 SOLID Principles

**Single Responsibility Principle**
- Each controller handles one resource domain. Do not add inventory logic to the rates controller.
- Each utility function does one thing. `calculateInventoryStats()` computes stats — it does not fetch data.
- Routes define HTTP endpoints only — no business logic in route files.

**Open/Closed Principle**
- Extend behavior via new functions/modules, not by patching existing ones in place.
- Add new Zod schemas to `schemas` object in `validate.js` — do not restructure existing schemas.
- New shift behaviors should extend the shift column mapping logic, not rewrite it.

**Liskov Substitution Principle**
- All controllers must follow the `asyncHandler(async (req, res) => {...})` contract.
- All operational errors must be thrown as `AppError(message, statusCode)` — never throw raw `Error` objects in controllers.

**Interface Segregation Principle**
- Middleware is composable: `[verifyToken, isAdmin]` on routes that need both checks. Never merge them.
- API endpoints should not return data beyond what the caller needs. Non-admins must not receive `purchase_price`.

**Dependency Inversion Principle**
- Controllers depend on the `prisma` singleton abstraction — never on a concrete DB connection.
- Always import from `../lib/prisma` — never `new PrismaClient()`.
- The `getRatesMapForDate()` helper abstracts rate lookup — depend on this, not on raw queries.

### 5.2 Enterprise Coding Standards

**Correctness over cleverness.** Write code that is obviously correct to the next engineer.

**Atomicity for multi-step operations.** Any operation that modifies more than one table MUST use `prisma.$transaction([...])`. Examples: lock + propagate, product + rate, category deactivate + cascade products.

**Fail fast.** Validate all inputs at the boundary before any business logic executes. If `validate()` returns null, `return` immediately.

**No silent failures.** Every error that is not explicitly handled must propagate to the global handler via `asyncHandler`. Never swallow errors with empty `catch` blocks.

**Idempotency.** Write-then-read operations (upserts, propagation) must be safe to run multiple times. System rows use `upsert` — never `create` — to prevent duplicate-key failures.

**Least privilege.** Middleware guards must be applied at the route level. Never check `req.user.role` inside a controller to decide if an operation is allowed — that logic belongs in route-level middleware.

**No partial states.** If a lock operation fails mid-way, the day must remain unlocked and the next day must remain unchanged. Transactions enforce this.

---

## 6. Code Patterns — Required

These patterns are **non-negotiable**. Deviating from them introduces bugs and breaks the error handling contract.

### 6.1 Controller Pattern (Backend)

```js
const asyncHandler = require('../middleware/asyncHandler');
const { validate, parseId, schemas } = require('../utils/validate');
const AppError = require('../utils/AppError');
const prisma = require('../lib/prisma');

// ✅ CORRECT
module.exports.getProduct = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Product ID');    // throws AppError(400) on invalid
    const product = await prisma.product.findUnique({
        where: { id },
        include: { category: true }
    });
    if (!product) throw new AppError('Product not found', 404);
    res.json(product);
});

// ✅ CORRECT — with body validation
module.exports.createProduct = asyncHandler(async (req, res) => {
    const data = validate(schemas.createProduct, req, res);
    if (!data) return;   // validate() already sent 400 — exit immediately
    const product = await prisma.product.create({ data });
    res.status(201).json(product);
});

// ❌ WRONG — never use try/catch in controllers
module.exports.badController = async (req, res) => {
    try {
        const result = await prisma.product.findMany();
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });  // bypasses global handler
    }
};
```

### 6.2 Atomic Transactions (Backend)

```js
// ✅ CORRECT — lock + propagate in one transaction
const [lock, propagation] = await prisma.$transaction([
    prisma.inventoryLock.upsert({ ... }),
    prisma.dailyInventory.createMany({ ... }),
]);

// ❌ WRONG — two separate awaits that can leave partial state
await prisma.inventoryLock.upsert({ ... });
await prisma.dailyInventory.createMany({ ... });
```

### 6.3 Rate Resolution (Backend)

```js
// ✅ CORRECT — always use the helper
const { getRatesMapForDate } = require('../utils/ratesHelper');
const ratesMap = await getRatesMapForDate(date);  // { [product_id]: rateRow }

// ❌ WRONG — direct query bypasses historical rate logic
const rates = await prisma.rateSheet.findMany({ where: { is_current: true } });
```

### 6.4 Date Handling (Frontend)

```js
// ✅ CORRECT
import { getIndiaDate, getYesterday, formatDateDisplay } from '../utils/dateUtils';
const today = getIndiaDate();              // "2026-04-03"
const yesterday = getYesterday();          // "2026-04-02"
const display = formatDateDisplay(today);  // "Friday, April 3, 2026"

// ❌ WRONG — new Date() gives local machine timezone, not India time
const today = new Date().toISOString().slice(0, 10);
```

### 6.5 API Calls (Frontend)

```js
// ✅ CORRECT — always use the shared instance
import api from '../api/axios';
const res = await api.get('/api/products');

// ❌ WRONG — bypasses JWT interceptors and auth error handling
import axios from 'axios';
const res = await axios.get('http://localhost:5001/api/products');
```

### 6.6 Error Display (Frontend)

```js
// ✅ CORRECT — read server message, fall back gracefully
setNotification({
    message: err.response?.data?.message || 'Operation failed. Please try again.',
    type: 'error'
});

// ❌ WRONG — exposing raw error objects or full stack traces to users
console.error(err);
alert(err.message);
```

---

## 7. What NOT to Do

These are common mistakes that break existing contracts. Never do these.

| Do NOT | Reason |
|--------|--------|
| `new PrismaClient()` in any file | Leaks database connections; use `lib/prisma.js` singleton |
| `new Date()` in frontend code | Returns local machine timezone; always use `dateUtils.js` |
| Create new axios instances | Bypasses JWT auth interceptors; use `src/api/axios.js` |
| Try/catch blocks in controllers | Bypasses global error handler; use `asyncHandler` |
| Throw raw `new Error()` in controllers | Bypasses `isOperational` check; use `AppError` |
| Return 500 for validation errors | Misleads callers; validation failures are always 400 |
| Query rates directly in reports | Breaks historical rate lookup; use `getRatesMapForDate()` |
| Store `purchase_price` in frontend state for non-admins | Data leakage; server already filters this |
| Skip `finalize` chain check for non-first shifts | Allows entries without settled opening stock |
| Use `display_order` directly to identify Morning/Evening shifts | Use `is_last_shift` and `display_order` semantics together |
| Edit migration files | Migrations are immutable; create a new migration |
| Commit `.env` files | Credentials must never be in version control |
| Use `console.log` in server code | Use the Winston logger from `config/logger.js` |
| Hardcode `shift_id` values | Shift IDs are DB-seeded and may differ between environments |

---

## 8. Security Requirements

The following security controls are always required:

1. **JWT Validation**: Every protected route must have `verifyToken` in the route definition. Never skip it even for "convenience" endpoints.
2. **Role Enforcement**: Admin routes must have `[verifyToken, isAdmin]`. Super-admin operations must check `req.user.is_super_admin` explicitly in the controller.
3. **Input Validation**: All mutation endpoints (`POST`, `PUT`, `PATCH`) MUST call `validate(schemas.xxx, req, res)` before any DB access.
4. **Password Security**: Bcrypt with `BCRYPT_ROUNDS = 10`. Never store or log plain-text passwords.
5. **No Purchase Price Leakage**: The `purchase_price` field must be removed from responses for non-admin users. This is enforced in `rates.controller.js` — never bypass.
6. **Rate Limiting**: Do not remove or weaken the existing rate limiters in `app.js`. The login endpoint has a 20/hr strict limit to prevent brute force.
7. **CORS**: Only origins listed in `CLIENT_URL` env var are allowed. Never set `origin: '*'` in production.
8. **Audit Trail**: Destructive operations (delete user, lock day) should produce audit records in `AuditLog`.
9. **Super-admin Protection**: No code path may delete a `is_super_admin = true` user, including via cascade. The only way to remove the flag is an explicit demotion to admin by *another* super admin (`PUT /api/users/:id`, audited with old/new `is_super_admin`); the root super admin (`ROOT_SUPER_ADMIN_USERNAME`) and the caller themself are refused. An active super admin must be demoted before deactivation.
10. **SQL Injection**: All DB access is through Prisma ORM. Never use raw `prisma.$queryRaw` with user input without parameterized bindings.

---

## 9. Local Development Setup

### Backend
```bash
cd server
npm install
# create .env with the variables in §10 (there is no server/.env.example)
npx prisma migrate deploy
node prisma/seed.js            # seeds the product catalogue (41 products)
npm start                      # http://localhost:5001
```

### Frontend
```bash
cd client
npm install
cp .env.example .env           # VITE_API_URL=http://localhost:5001
npm run dev                    # http://localhost:5173
```

### Run Tests
```bash
cd server
npm run lint                   # ESLint (the client has the same script); size and complexity are warnings
npm test                       # Playwright API tests (mock Prisma), sequential, single worker
npm run test:coverage          # same, with the c8 coverage gate used in CI

cd client
npm test                       # Vitest + React Testing Library (jsdom)
npm run test:coverage          # same, with the coverage gate used in CI
```

---

## 10. Environment Variables

### Server (`server/.env`)
| Variable | Required | Purpose |
|----------|:---:|---------|
| `DATABASE_URL` | Yes | Prisma DB connection string (with connection pooling) |
| `DIRECT_URL` | Yes | Prisma direct connection (for migrations, no pooling) |
| `JWT_SECRET` | Yes | JWT signing key — minimum 20 characters |
| `CLIENT_URL` | Yes | Comma-separated CORS-allowed origins |
| `NODE_ENV` | Yes | `development` or `production` |
| `ROOT_SUPER_ADMIN_USERNAME` | Yes | Super admin (admin + `is_super_admin`) seeded on startup |
| `ROOT_SUPER_ADMIN_PASSWORD` | Yes | Min 8 chars; synced to the account on every startup |
| `LOGIN_RATE_LIMIT` | No | Login attempts per hour per IP. Default 20. **Staging only** (e.g. `200`) so repeated automation runs are not refused; leave unset in production |
| `SALES_CREDIT_RATE_LIMIT` | No | Salesperson credit entries per minute per user. Default 20. **Staging only** (e.g. `300`); leave unset in production |
| `PORT` | No | Default: 5001 |
| `LOKI_URL` / `LOKI_USER` / `LOKI_TOKEN` | No | All three set = request logs, CPU / memory, audit lines, daily totals, warnings and errors also go to Grafana Loki (`server/config/lokiTransport.js`); dashboard in `docs/grafana/` |
| `SLACK_ERROR_ALERTS_ENABLED` | No | Exactly `true` = the app posts Slack alert cards (see Alerts below) |
| `SLACK_ALERT_WEBHOOK_URL` / `SLACK_WEBHOOK_URL` | No | Slack incoming webhook for those cards; the first wins |
| `GRAFANA_DASHBOARD_URL` | No | Dashboard address; adds an "Open in Grafana" link to each card |
| `LARGE_AMOUNT_ALERT` | No | Credit or payment amount (₹) that posts a Slack card. Default 5000; 0 turns it off |
| `LOKI_ENV` | No | `env` label on Loki logs, to tell staging from production (default `NODE_ENV`) |

### Client (`client/.env`)
| Variable | Required | Purpose |
|----------|:---:|---------|
| `VITE_API_URL` | Yes | Backend base URL |

---

## 11. Deployment Architecture

```
User Browser
    │
    ▼
Vercel CDN (client/)
    │  REST API calls
    ▼
Render (server/) ← NODE_ENV=production
    │  Prisma ORM
    ▼
Supabase (PostgreSQL)
```

**Cold-start tolerance:** The Axios instance has a 90-second timeout (`client/src/api/axios.js`) to handle Render free-tier cold starts. Do not reduce this.

**Auto-lock:** at 1 AM India every earlier date is closed for salespersons (day, and each shift's stock and customer credit), submitted or not; an admin unlock lasts until the next 1 AM. The rule is `server/services/autoLockService.js`, applied before salesperson writes, on lock reads, at startup and once a day. Idempotent.

**Alerts:** Slack cards only (Grafana has no alert rules), on when `SLACK_ERROR_ALERTS_ENABLED=true` and a webhook is set. They cover every 4xx / 5xx response, server start and stop, frontend crashes, and risky changes (including backdated or large credit entries, repeated failed sign-ins and unsubmitted shifts). Normal daily entry stays quiet. Which change is risky is decided in one place, `server/utils/riskAlerts.js`, from the audit record: add a rule there, never a card call in a controller. Bodies are masked by `server/utils/maskBody.js`: add any new secret field name there.

**Grafana:** with Loki on, the once-a-minute `runtime` lines carry `version` and `commit` (the dashboard's release panel and start markers read them).

**Build version:** the git tag (falls back to `package.json` version) and short commit are shown in the sidebar footer and login page (`client/src/components/VersionTag.jsx`), in `GET /health` (`version`, `commit`, `builtAt`), boot logs and the Slack alert cards.
- **Server:** `utils/version.js` reads `server/version.json` (written by `npm run build` via `scripts/write-version.js`, gitignored), else detects live from `RENDER_GIT_COMMIT` / git. `APP_VERSION` env overrides the tag.
- **Client:** `vite.config.js` injects `__APP_VERSION__`, `__APP_COMMIT__`, `__APP_BUILT_AT__`; read them only via `utils/appVersion.js`. `VITE_APP_VERSION` overrides the tag.
- To release: `git tag v1.4.0 && git push origin v1.4.0` on `main` before deploying. If a host's clone has no tags, the `package.json` version is shown.

---

## 12. Key File Index

| File | Purpose |
|------|---------|
| `server/prisma/schema.prisma` | Single source of truth for all DB models (13 models) |
| `server/app.js` | Express config, full middleware stack, global error handler |
| `server/utils/errorAlerts.js` | Slack alert cards: 4xx / 5xx, server start / stop, frontend crashes, risky changes |
| `server/utils/riskAlerts.js` | Which audit records and stock saves deserve a card |
| `server/routes/client-errors.routes.js` | Public `POST /api/errors/client` crash beacon (30 / hour, always 200) |
| `client/src/utils/errorReporting.js` | Sends render, click and background errors to that beacon, with page, build and device |
| `server/index.js` | Server startup, graceful shutdown, startup scripts |
| `server/middleware/auth.middleware.js` | `verifyToken`, `isAdmin`, `isSuperAdmin` |
| `server/middleware/asyncHandler.js` | Async controller wrapper |
| `server/utils/validate.js` | All Zod schemas, `validate()`, `parseId()` |
| `server/utils/AppError.js` | Operational error class |
| `server/utils/calculations.js` | `calculateInventoryStats()` |
| `server/utils/indiaDate.js` | `getIndiaDate()`: today as `YYYY-MM-DD` in India — the only definition on the server |
| `client/src/utils/sheetFormat.js` | Quantity, rupee, shift-time and finalized-at formatting shared by the stock form and sales reports |
| `server/utils/ratesHelper.js` | `getRatesMapForDate()` — historical rate lookup |
| `server/utils/constants.js` | `SYSTEM_USER_ID`, `JWT_EXPIRES_IN`, `AUTO_LOCK_HOUR`, etc. |
| `server/lib/prisma.js` | Prisma singleton — always import this |
| `server/config/logger.js` | Winston logger — use instead of `console.log` |
| `server/controllers/inventory.controller.js` | Stock endpoints: validate, call a service, answer |
| `server/services/stockEntryService.js` + `stockViewService.js` + `shiftStock.js` | Core domain logic: saving and reading a shift's stock, and which columns each shift writes |
| `server/services/openingStockService.js` | Opening stock: propagation to the next day, and what each shift starts with |
| `server/controllers/inventory-lock.controller.js` | Day-level lock + auto-lock logic |
| `server/controllers/customers.controller.js` | Admin-only customer credit ledger (balance = SUM of `signed_amount`, negative = advance from a confirmed excess payment; every entry is corrected by edit or delete, audited; no reversals) |
| `server/controllers/sales-credit.controller.js` + `routes/sales-credit.routes.js` | Salesperson customer credit: read customers/ledger, create credit/payment entries (today by default, overpayment kept as advance, closed once the shift or day is locked) and edit/delete their own (today's, or an admin-unlocked date); guarded by `isSalesperson` |
| `server/services/autoLockService.js` | `autoLockDate()`: the 1 AM rule that closes past days and shifts for salespersons |
| `server/services/creditReportService.js` | `loadCreditReport()`: credit given / recovered between two dates, shared by the admin report (`GET /api/customers/report`) and the salesperson's own `GET /api/sales-credit/report` |
| `client/src/pages/SalesCreditReport.jsx` | Salesperson "My Credit Report" tab at `/sales-credit/report`: the credit report for the month so far, own entries only |
| `client/src/pages/BulkEntry.jsx` + `server/services/bulkEntryService.js` | Bulk credit / recovery entry for many customers at once (admin `/customers/bulk`, salesperson `/sales-credit/bulk`); one transaction, all or nothing |
| `server/services/customerLedgerService.js` | Shared ledger helpers + `recordLedgerEntry` / `loadLedgerView`, used by admin and salesperson controllers |
| `server/utils/pagination.js` | `parsePaging()` / `buildPagination()` — shared page/limit contract for list endpoints |
| `server/utils/ledgerFilters.js` | Ledger column filters: `parseLedgerFilters()`, `applyLedgerFilters()`, `buildFilterOptions()` |
| `server/utils/customerLedger.js` | Pure ledger helpers: running balance, ledger floor (integer paise) |
| `.github/workflows/` | CI/CD: `pr-checks` → `auto-merge-develop` → `staging-pipeline` (deploy wait, API + UI automation, release PR) → `production-verify`; runbook in `docs/release-pipeline.md` |
| `server/automation-api/` | Realtime API suite (Playwright + TypeScript) against the deployed backend and its real database; rules in its `CLAUDE.md`, usage in its `README.md`, mocked-spec map in `COVERAGE.md`. New endpoint behaviour gets a spec here as well as in `server/tests/playwright` |
| `client/automation-ui/` | Black-box UI suite (Playwright + TypeScript) against the deployed frontend and its real API: 80 tests in 12 spec files (auth, catalog, users, settings, customers, ledger, sales credit, credit summaries, stock entry + locks, sales reports, audit); rules in its `CLAUDE.md`, spec list in `README.md`, Vitest-test map in `COVERAGE.md`. New user-facing flows get a journey here as well as a Vitest test |
| `docs/` | System documentation library (`docs/README.md`): product, architecture, domain, workflows, security, testing, CI/CD, contributing, glossary |
| `server/utils/rateLimitConfig.js` | `limitFromEnv()`: reads a rate-limit ceiling from an env var, falling back to the production default on anything invalid |
| `client/src/App.jsx` | Route tree, `ProtectedRoute`, `AdminRoute` |
| `client/src/context/AuthContext.jsx` | Global auth state, `useAuth()` hook |
| `client/src/api/axios.js` | Shared Axios instance with JWT interceptors |
| `client/src/utils/dateUtils.js` | India timezone date helpers |
| `client/src/components/Layout.jsx` | App shell, sidebar nav, role-based menu |
| `client/src/components/InventoryForm.jsx` | Core stock entry form; state in `hooks/useStockSheet.js`, sums in `utils/stockMath.js`, table in `components/stock/` |
| `client/src/components/PageHeader.jsx` · `Modal.jsx` · `ModalActions.jsx` | The one page heading and dialog design; table look lives in `client/src/index.css` |
| `client/src/pages/Customers.jsx` | Customer Credit split view: collapsible customer list (search, All/Pending/Cleared) + the open customer's ledger |
| `client/src/components/CustomerLedgerPanel.jsx` | One customer's balance, Record Payment / Add Credit and ledger — used by the split view and `/customers/:id` |
| `client/src/pages/CustomerCreditAggregate.jsx` | Admin Aggregated Credit: one day's customer credit split by salesperson (+ Admin) with totals; data from `GET /api/customers/daily-summary/by-salesperson` (`server/services/dailySummaryService.js`) |
| `client/src/pages/SalesCredit.jsx` | Salesperson view at `/sales-credit`: customer list, ledger, Record Payment / Add Credit, edit / delete own open entries |
| `client/src/utils/balance.js` | Customer balance presentation: owed red / settled green / advance (excess payment) purple, `formatBalance()` |

---

## 13. Git & Branching Standards

- **Main branch is protected.** Never force-push to `main`.
- **Feature branches:** `feature/<short-description>` — e.g., `feature/shift-summary-export`
- **Bug fixes:** `fix/<short-description>` — e.g., `fix/propagation-race-condition`
- **Commit messages:** Imperative mood, present tense. Max 72 chars subject line.
  - Good: `Add opening stock auto-propagation on day lock`
  - Bad: `fixed the thing`, `WIP`, `changes`
- **Never commit:** `.env`, `node_modules/`, `logs/`, `prisma/migrations/*.sql` (only commit auto-generated migration files, never hand-edit them)
- **Test before pushing:** Run `npm test` in `server/` **and** `client/` and verify no failures.
- **One branch, one PR.** If a branch already has an **open** PR into `develop`, push follow-up changes to that same branch so they land in that PR — do not open a second PR or a new branch for the same work. Only start a fresh branch from `origin/develop` (and open a new PR) once the earlier PR has been merged or closed; check for an open PR before pushing.
- **Pull requests always target `develop` — never `main`.** Open the PR as soon as the branch is pushed; only the maintainer promotes `develop` → `main`.
- **Auto-merge:** a PR into `develop` merges itself once every `pr-checks` job passes (add the `no-auto-merge` label to hold it). Merging to `develop` then runs `staging-pipeline`, which opens the `develop` → `main` release PR when API and UI automation pass. See `docs/release-pipeline.md`.
- **Base branch:** Feature work targets `develop` (PRs into `main` come from `develop`). Branch from and merge `origin/develop` — `main` lacks the UI test job and coverage gates, so a branch cut from it will fail CI.

---

## 14. Definition of Done — Every Feature

A change is not finished until all of this is true. Run it yourself; do not rely on CI to find out.

1. **Tests written with the feature**, in the same commit: server → matching `tests/playwright/*.spec.js` (plus `access-control.spec.js` row for any new route); client → the page/component's `*.test.jsx`. Cover the new branches, not just the happy path.
2. **Both suites green with the coverage gate**, exactly as CI runs them:
   ```bash
   cd server && npm run test:coverage
   cd client && npm run test:coverage
   ```
3. **Existing tests updated** when behaviour intentionally changes (e.g. a raised limit) — never loosen or delete an assertion to get green.
4. **API contract changes** → update the route table in `server/CLAUDE.md`; UI/structure changes → `client/CLAUDE.md`; architecture/files → this file.
5. **Schema changes** → add a new Prisma migration (never edit existing ones) and note that `npx prisma migrate deploy` + `npx prisma generate` are required.
6. **Check CI on the PR** after pushing and fix failures before reporting done.
7. **Live spec for new endpoint behaviour** in `server/automation-api` (rules: its `CLAUDE.md`), `npx tsc --noEmit` clean, and its `COVERAGE.md` row updated. The live suite runs only after merge, so a break turns `Staging Verified` red.
8. **Live journey for a new user-facing flow** in `client/automation-ui` (rules: its `CLAUDE.md`), `npm run typecheck` clean, and its `COVERAGE.md` row updated.

---

---

## 15. Live Automation Suites

| Suite | Folder | Contract | Runs |
|-------|--------|----------|------|
| API | `server/automation-api/` | `server/automation-api/CLAUDE.md` | after a merge to `develop` (gate); `@smoke` after a merge to `main` |
| UI | `client/automation-ui/` | `client/automation-ui/CLAUDE.md` | after the API suite passes, against staging only (needs the same `E2E_*` accounts) |

Binding rules for both: everything a test creates is `E2E-` named and removed afterwards; never sign in per test (login is
20/hour/IP); automation accounts must not use MFA (this system has no PINs and no account lock-out); read-only `@smoke`
is the only thing that may touch production; configuration comes from environment variables only.

Documentation library: `docs/README.md`.

*This document is the engineering contract for this codebase. Keep it current whenever architecture changes.*
