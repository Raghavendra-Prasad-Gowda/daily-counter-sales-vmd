# CLAUDE.md — Server (Backend)

> **Scope:** This document governs all engineering decisions for the `server/` directory.
> It supplements the root `CLAUDE.md`. Both documents apply simultaneously.
> Always read the root CLAUDE.md first.

---

## 1. Runtime & Entry Points

- **Runtime:** Node.js, Express 5
- **Port:** 5001 (configurable via `PORT` env var)
- **Entry point:** `server/index.js` — starts server, runs startup scripts (super-admin seed, lock past dates), handles graceful shutdown on `SIGTERM`
- **App setup:** `server/app.js` — middleware stack, route mounting, global error handler

---

## 2. Middleware Stack (in order, `app.js`)

| # | Middleware | Scope | Purpose |
|---|-----------|-------|---------|
| 1 | `helmet()` | All routes | Sets secure HTTP headers (X-Content-Type-Options, X-Frame-Options, etc.) |
| 2 | `errorAlertMiddleware` (`utils/errorAlerts.js`) | All routes | Posts a Slack card for every 4xx / 5xx response (when alerts are on); before CORS and the limiters so their refusals are included |
| 2a | `cors(corsOptions)` | All routes | Whitelist from `CLIENT_URL` env var (comma-separated); `credentials: true`; any other origin gets 403 |
| 3 | `requestLog` (`config/requestLog.js`) | All routes except `/health` and `/` | One `request` line per request: method, path, `route` (ids and dates collapsed), status, ms, role and user id, masked request and response bodies |
| 4 | `rateLimit` (global) | `/api/*` | 5000 req / 15 min — prevents API abuse |
| 5 | `rateLimit` (strict) | `/api/auth/login` only | 20 req / hr — prevents brute-force. A test environment may raise it with `LOGIN_RATE_LIMIT` (`utils/rateLimitConfig.js`); unset in production |
| 6 | `cookieParser()` | All routes | Parses httpOnly cookies |
| 7 | `express.json()` | All routes | Parses JSON request body |

**Do not reorder these.** `helmet` must be first. Rate limiters must precede route handlers.

---

## 3. Global Error Handler (`app.js`)

The global error handler is the last middleware in `app.js`. It handles all errors forwarded via `next(err)` (from `asyncHandler`) and thrown errors.

| Condition | HTTP Status | Response |
|-----------|:-----------:|---------|
| `err.isOperational === true` | `err.statusCode` | `{ message: err.message }` (plus `err.details`, if set — bulk entry names the refused `customer_id`) |
| Prisma `P2002` (unique constraint) | 400 | "A record with those values already exists" |
| Prisma `P2025` (record not found) | 404 | "Record not found" |
| Prisma `P2003` (FK constraint) | 400 | "Cannot delete: this record has associated data" |
| Any other error | 500 | Generic message in prod; stack trace in dev |

**Rule:** Non-operational errors (unexpected crashes) are logged internally via Winston. The client always receives a generic 500 message — never a stack trace — in production.

---

## 4. Authentication & Authorization Middleware (`middleware/auth.middleware.js`)

### `verifyToken`
Extracts JWT from one of (priority order):
1. `req.cookies.token` — httpOnly cookie set at login
2. `Authorization: Bearer <token>` header — primary method for API calls
3. `x-access-token` header — legacy fallback

Sets `req.user = { id, role, is_super_admin }` on success. **Every request re-checks the account in the database**: it must still exist, be active and have the role in the token (`prisma.user.count({ where: { id, role, is_active: true, token_version: tv } })`), else 401, so deactivation, a role change or a new password takes effect at once. `tv` is the account's `token_version` when the token was signed (missing = 0); change-password, reset-password and a changed `ROOT_SUPER_ADMIN_PASSWORD` raise it. The two endpoints return a fresh `accessToken` (and cookie) when you changed your own, via `utils/session.js`; a pending MFA token carries `tv` too. When the token claims `isSuperAdmin`, the flag is re-checked too, so a demoted super admin loses the rights immediately. A database error in either check is a 500, never a pass.

| Failure Condition | HTTP Status | Message |
|-------------------|:-----------:|---------|
| No token present | 403 | "No token provided!" |
| Invalid or expired token, or the account is gone, inactive, re-roled or has a new password | 401 | "Unauthorized!" |

### `isAdmin`
Requires `req.user.role === 'admin'`. Returns 403 "Require Admin Role!" otherwise.

### `isSalesperson`
Requires `req.user.role === 'salesperson'` (`verifyToken` has already checked the account) and loads the salesperson's current `shift_id`. Admins are refused (403 "Require Salesperson Role!"); they use `/api/customers`. A database error is a 500, never a pass.

### `isSuperAdmin`
Requires `req.user.role === 'admin' && req.user.is_super_admin === true`. Returns 403 otherwise.

### Applying Guards on Routes
```js
// ✅ CORRECT — guards live on route definitions, not inside controllers
router.get('/', verifyToken, controller.list);
router.post('/', verifyToken, isAdmin, controller.create);
router.post('/:id/reset-password', verifyToken, isAdmin, controller.resetPassword);

// ❌ WRONG — role checks inside controller bypass middleware composability
module.exports.create = asyncHandler(async (req, res) => {
    if (req.user.role !== 'admin') throw new AppError('Forbidden', 403);
    // ...
});
```

---

## 5. Controller Pattern

All controllers MUST follow this exact pattern:

```js
const asyncHandler = require('../middleware/asyncHandler');
const { validate, parseId, schemas } = require('../utils/validate');
const AppError = require('../utils/AppError');
const prisma = require('../lib/prisma');

// Pattern A — Read with ID param
module.exports.getById = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Resource ID');
    const record = await prisma.resource.findUnique({ where: { id } });
    if (!record) throw new AppError('Resource not found', 404);
    res.json(record);
});

// Pattern B — Create with body validation
module.exports.create = asyncHandler(async (req, res) => {
    const data = validate(schemas.createResource, req, res);
    if (!data) return;   // validate() sent 400; return immediately
    const record = await prisma.resource.create({ data });
    res.status(201).json(record);
});

// Pattern C — Atomic multi-table operation
module.exports.lockDay = asyncHandler(async (req, res) => {
    const date = req.params.date;
    const [lock, systemRows] = await prisma.$transaction([
        prisma.inventoryLock.upsert({ where: { date }, create: {...}, update: {...} }),
        prisma.dailyInventory.createMany({ data: [...] }),
    ]);
    res.json({ lock, propagated: systemRows.count });
});
```

**Rules:**
- Never use `try/catch` — `asyncHandler` catches all rejections
- Never throw `new Error()` — always `new AppError(message, statusCode)`
- Never call `res.status(500)` directly
- Always `return` after `if (!data) return` following `validate()`
- Always `return` after sending a response — never write after `res.json()`

---

**Where code goes:** controllers validate, call and answer. Anything longer lives in `services/`: stock (`shiftStock`, `openingStockService`, `stockEntryService`, `stockViewService`), reports (`salesReportService`, `creditReportService`, `dailySummaryService`), customers (`customerListService`, `customerLedgerService`, `bulkEntryService`), plus `autoLockService`, `dailyTotals` and `mfaService`. `npm run lint` must pass; it warns past complexity 20, 100 lines per function or 400 per file.

---

## 6. Validation (`utils/validate.js`)

### `validate(schema, req, res)`
Validates `req.body` against the given Zod schema.
- **Returns:** Parsed + coerced data object on success
- **On failure:** Sends `400 { message: "..." }` response, **returns `null`**
- **Caller must immediately `return` when `null`** — the response is already sent

### `parseId(value, name?)`
Parses a route param string to a positive integer. Digits only (`"1abc"` is refused).
- **Throws:** `AppError(400, "Invalid <name>")` on non-numeric or negative input
- **Use:** Always use instead of raw `parseInt(req.params.id)`

### Full Schema Reference

| Schema Key | Used In | Required Fields | Optional Fields |
|-----------|---------|-----------------|-----------------|
| `login` | POST /api/auth/login | `username`, `password` | — |
| `register` | POST /api/auth/register | `username`, `password` | `mobile`, `role` (`super_admin` \| `admin` \| `salesperson`), `shift_id` |
| `createProduct` | POST /api/products | `name`, `unit` | `category_id`, `type` (may be `null`) |
| `updateProduct` | PUT /api/products/:id | — | `name`, `category_id`, `type` (may be `null`), `unit`, `is_active` |
| `createCategory` | POST /api/categories | `name` | `description` |
| `updateCategory` | PUT /api/categories/:id | — | `name`, `description`, `is_active` |
| `createRate` | POST /api/rates | `product_id`, `purchase_price`, `selling_price`, `effective_date` | — |
| `updateRate` | PUT /api/rates/:id | — | `purchase_price`, `selling_price`, `effective_date`, `is_current` |
| `upsertInventory` | POST /api/inventory/daily | `date`, `items[]` | `finalize` |
| `resetPassword` | POST /api/users/:id/reset-password | `password` (min 8) | — |
| `changePassword` | POST /api/settings/change-password | `currentPassword`, `newPassword` | — |
| `verifyMfaLogin` | POST /api/auth/mfa/verify | `mfaToken`, `code` | — |
| `mfaSetupToken` | POST /api/auth/mfa/setup-required | `mfaToken` | — |
| `confirmRequiredMfa` | POST /api/auth/mfa/confirm-required | `mfaToken`, `code` (6 digits) | — |
| `confirmMfa` | POST /api/mfa/confirm | `code` (6 digits) | — |
| `disableMfa` | POST /api/mfa/disable | `password` | — |
| `setMfaRequired` | PUT /api/users/:id/mfa-required | `required` (boolean) | — |
| `updateUser` | PUT /api/users/:id | — | `username`, `mobile`, `role` (`super_admin` \| `admin` \| `salesperson`), `shift_id`, `is_active` |
| `updateProfile` | PUT /api/settings/profile | — | `username`, `mobile` |
| `updateAppSettings` | PUT /api/settings/app | `{ key: value }` map | — |
| `reorderProducts` | PATCH /api/products/reorder | `productOrders[]` | — |
| `reorderCategories` | PATCH /api/categories/reorder | `categoryOrders[]` | — |

**Dates in the path or query** go through `parseDateParam(value, name)`: anything that is not a real `YYYY-MM-DD` calendar date (`2026-02-31`, `today`) is 400. **"Today"** is always `getIndiaDate()` from `utils/indiaDate.js`; never derive it from the server clock's own day.

Adding new schemas: append to the `schemas` object in `validate.js`. Never rename or restructure existing schemas.

---

## 7. Database Schema (`prisma/schema.prisma`)

13 models. Key relationships:

```
Shift ──< User ──< DailyInventory >── Product >── RateSheet
                                              └── Category
Shift ──< ShiftLock
InventoryLock (1 per date)
User ──< AuditLog
AppSettings (key-value store)
```

### Critical Model Rules

**`DailyInventory`** — core transaction table
- Unique constraint: `[product_id, date, created_by, is_system_row]`
- `created_by = 1` (`SYSTEM_USER_ID`) + `is_system_row = true` = auto-propagated row from previous night
- `shift_id` tracks which shift entered the row (nullable for system rows)
- All stock fields default to `0` — `opening_stock` is nullable (may not exist yet)
- Upsert on this table MUST use the unique constraint, never find-then-create

**`RateSheet`** — immutable rate history
- `is_current = true` = on the rate sheet: the price in force, plus any scheduled for a later date (a new row retires only its own kind, so a scheduled price never replaces today's early)
- Historical records are never deleted — only `is_current` is set to `false`
- `effective_date` change → new record created, old one marked `is_current = false`
- No cascade delete on `product_id` FK — rates survive product deactivation

**`User`**
- MFA columns: `mfa_secret` (encrypted TOTP secret), `mfa_enabled`, `mfa_backup_codes` (bcrypt hashes), `mfa_required` (policy set by a super admin). Demoting an admin to salesperson clears all four. `GET /api/users` also returns `mfa_enabled` / `mfa_required` (never the secret or codes). Deploying needs `npx prisma migrate deploy` + `npx prisma generate`
- `is_active = false` = soft-delete (records are retained)
- `is_super_admin` is a standalone boolean, not a role value
- `role` enum values: `'admin'`, `'salesperson'`. The API also accepts `'super_admin'` as a *request* role on register / `PUT /api/users/:id` (super admins only): it is stored as `role = 'admin'` + `is_super_admin = true`. A super admin can only be changed to `admin` (demotion — see `PUT /api/users/:id`), never straight to `salesperson` (400)
- `SYSTEM_USER_ID = 1` is reserved; never assign to a real person

**`InventoryLock` vs `ShiftLock`**
- `InventoryLock`: one record per day; locking triggers opening stock propagation
- `ShiftLock`: one record per `(date, shift_id)` pair; `is_locked` controls stock editing, `credit_locked` (separate) controls the salesperson's customer credit entries. Migration `20261206000000_shift_lock_credit_locked` (needs `prisma migrate deploy` + `generate`) backfills `credit_locked = is_locked`

### DB Access Rules
```js
// ✅ CORRECT — always the singleton
const prisma = require('../lib/prisma');

// ❌ WRONG — leaks connections
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
```

**Never edit migration files.** Run `npx prisma migrate dev --name <description>` to generate new ones.

---

## 8. API Routes Reference

All routes are under `/api/`. All routes require `verifyToken` unless explicitly marked public. Every `:date`, `startDate` and `endDate` on the inventory, lock and shift-lock routes is validated (400 otherwise).

### Auth — `/api/auth`
| Method | Path | Middleware | Description |
|--------|------|-----------|-------------|
| POST | `/login` | — | Authenticate; sets httpOnly cookie + returns `accessToken` in body. An unknown name, a wrong password and an inactive account with a wrong password get the same 401; "Account is inactive" needs the right password |
| POST | `/logout` | verifyToken | Clears httpOnly cookie; logs LOGOUT audit event |
| POST | `/register` | verifyToken, isAdmin | Create new user; only super-admins can create admins |
| POST | `/mfa/verify` | — (pending `mfaToken`; 15 req / 15 min) | MFA login step 2 for an enrolled admin: `{ mfaToken, code }` (6-digit TOTP or `XXXXX-XXXXX` backup code, which is consumed). Returns the normal login body |
| POST | `/mfa/setup-required` | — (pending `mfaToken`; 30 req / 15 min) | Forced enrollment step 1 (account has `mfa_required`, not enrolled): returns `{ otpauth, qrCodeDataUrl }`, stores an encrypted pending secret |
| POST | `/mfa/confirm-required` | — (pending `mfaToken`; 15 req / 15 min) | Forced enrollment step 2: `{ mfaToken, code }`; enables MFA and returns the login body plus one-time `backupCodes` |

**CSRF** (`middleware/csrf.middleware.js`): a `POST`/`PUT`/`PATCH`/`DELETE` authenticated only by the session cookie must send `X-CSRF-Token` equal to the `csrfToken` cookie set at login (403 otherwise). Requests with `Authorization` / `x-access-token` (the web client) the sign-in endpoints and the public crash beacon are exempt.

**MFA login flow (admins only; salespersons never):** after a correct password, `POST /login` returns `{ mfaVerifyRequired: true, mfaToken }` (`mfa_enabled`) or `{ mfaSetupRequired: true, mfaToken }` (`mfa_required` but not enrolled) **instead of a session** — no cookie, no `accessToken`. `mfaToken` is a 5-minute JWT `{ mfaUserId, mfaPending }`; `verifyToken` rejects any token carrying `mfaPending` (401), so it can only be redeemed at the `/mfa/*` endpoints above. TOTP secrets are AES-256-GCM encrypted at rest (`utils/mfaCrypto.js`, key derived from `JWT_SECRET` — rotating it forces re-enrollment); backup codes are bcrypt-hashed. Wrong codes write an `MFA_FAILED` audit row (the refused request also posts the usual 4xx card). There is no account lockout; brute force is limited by the per-endpoint rate limiters.

### MFA — `/api/mfa` (self-service, calling super admin only) and policy
| Method | Path | Middleware | Notes |
|--------|------|-----------|-------|
| GET | `/api/mfa/status` | verifyToken, isSuperAdmin | `{ mfaEnabled }` |
| POST | `/api/mfa/setup` | verifyToken, isSuperAdmin | Returns `{ otpauth, qrCodeDataUrl }`; 400 if already enabled |
| POST | `/api/mfa/confirm` | verifyToken, isSuperAdmin | `{ code }` (6 digits); enables MFA, returns one-time `{ backupCodes }` |
| POST | `/api/mfa/disable` | verifyToken, isSuperAdmin | `{ password }`; wipes secret + backup codes. A wrong password is 400, not 401 (the client signs out on 401) |
| PUT | `/api/users/:id/mfa-required` | verifyToken, isSuperAdmin | `{ required: boolean }`; target must be an `admin`, not yourself. `true` only sets the policy (they enrol at next login); `false` also wipes their enrollment. Audited (`MFA_REQUIRED_SET/UNSET`) |

### Products — `/api/products`
| Method | Path | Middleware | Description |
|--------|------|-----------|-------------|
| GET | `/` | verifyToken | List products; `?active=all` includes inactive |
| GET | `/:id` | verifyToken | Single product |
| POST | `/` | verifyToken, isAdmin | Create product (atomically creates default rate entry). 400 `A product with that name already exists` when an **active** product has the name (trimmed, case-insensitive; `assertNameFree` in the controller, there is no DB unique index). An unknown `category_id` is 400 `Category not found` (create and update) |
| PUT | `/:id` | verifyToken, isAdmin | Update; deactivating cascades to rates (atomic). The name check runs only when the name changes or an inactive product is reactivated |
| DELETE | `/:id` | verifyToken, isAdmin | Soft-delete (`is_active = false`); atomic with rate deactivation |
| PATCH | `/reorder` | verifyToken, isAdmin | Bulk `display_order` update (atomic transaction) |

### Categories — `/api/categories`
| Method | Path | Middleware | Description |
|--------|------|-----------|-------------|
| GET | `/` | verifyToken | List; `?active=true/false` filter |
| POST | `/` | verifyToken, isAdmin | Create category |
| PUT | `/:id` | verifyToken, isAdmin | Update; deactivating cascades to products + rates |
| DELETE | `/:id` | verifyToken, isAdmin | Soft-delete; cascades to products |
| PATCH | `/reorder` | verifyToken, isAdmin | Bulk `display_order` update |

### Rates — `/api/rates`
| Method | Path | Middleware | Notes |
|--------|------|-----------|-------|
| GET | `/` | verifyToken | Without `date`: today's rate per product plus scheduled ones, each with `is_scheduled` (`toRateSheet`). Non-admins: `purchase_price` is hidden. `?date=YYYY-MM-DD` for historical (resolved by `getRatesMapForDate`; a malformed or impossible date is 400). |
| POST | `/` | verifyToken, isAdmin | Super-admins can backdate `effective_date`; "past" means before today **in India**, not the server's UTC date (an admin is refused yesterday even between 00:00 and 05:30 IST) — same rule on `PUT` |
| PUT | `/:id` | verifyToken, isAdmin | Changing `effective_date` creates new entry |
| DELETE | `/:id` | verifyToken, isAdmin | Sets `is_current = false` only; removing a price already in force also retires the ones it replaced |

### Inventory — `/api/inventory`
| Method | Path | Middleware | Notes |
|--------|------|-----------|-------|
| GET | `/daily/:date` | verifyToken | Shift-aware; salespersons see own shift only |
| GET | `/daily/:date/aggregate` | verifyToken, isAdmin | All shifts side-by-side with purchase price + profit |
| GET | `/daily/:date/shifts-summary` | verifyToken, isAdmin | Per-shift named breakdown; exposes all salesperson stock |
| GET | `/range/aggregate` | verifyToken, isAdmin | `?startDate=&endDate=[&userId=]`; includes purchase price + profit |
| POST | `/daily` | verifyToken | Upsert; `finalize=true` triggers shift finalization chain. Salespersons: a past date is auto-locked first (§9.7); 400 for a future date (India), 403 if the day is locked (`InventoryLock`, even when their own shift is open) or their shift is locked (`is_locked`); admins are not blocked. Quantities (`stock_received`, `stock_3pm_received`, `route_return`, `night_stock`) must be blank (= 0) or a number from -9,999,999 to 9,999,999 (`stockQuantity` in `validate.js`): negatives are accepted and flow through the sums; non-numeric or oversized values are 400. Every `product_id` must exist: 400 `Unknown product: <ids>` |

### Inventory Locks — `/api/inventory/lock`
| Method | Path | Middleware | Notes |
|--------|------|-----------|-------|
| GET | `/:date` | verifyToken | Returns lock status; applies the auto-lock (§9.7) to past dates |
| POST | `/:date` | verifyToken, isAdmin | Lock day + propagate opening stock to next day (atomic) |
| DELETE | `/:date` | verifyToken, isAdmin | Unlock day + clear next day's system rows (atomic) |
| GET | `/shift-lock/:date` | verifyToken | All shifts' lock status for a date (`is_locked` = stock entries, `credit_locked` = customer credit) |
| POST | `/shift-lock/:date/:shiftId` | verifyToken, isAdmin | Lock a shift; `?scope=stock\|credit\|both` (default `both`, else 400); unknown shift → 404 `Shift not found` |
| DELETE | `/shift-lock/:date/:shiftId` | verifyToken, isAdmin | Unlock a shift; same `?scope=`. Two independent locks: a salesperson finalizing sets both; admin can release stock editing without credit, or vice versa |

### Reports — `/api/reports`
| Method | Path | Middleware | Notes |
|--------|------|-----------|-------|
| GET | `/daily/:date` | verifyToken | Salespersons see own data only; admins can pass `?userId=` to filter |
| GET | `/daily/:fromDate/:toDate` | verifyToken | Same role-based filtering as above |
| GET | `/salespersons/:fromDate/:toDate` | verifyToken, isAdmin | Per-salesperson profit breakdown; admin only |

> **One person's report** (a salesperson's own, or `?userId=`): opening and sold quantities come from the figures saved with each row (`total_stock`, `remaining`), because a later shift opens with the previous shift's hand-over, not the shop's day opening. The all-shifts admin view uses the day opening and the last shift's closing stock.

> **Role filtering in reports:** `fetchReportData` always strips `purchase_price` and `total_profit` from responses when `req.user.role !== 'admin'`. The middleware guard is the outer fence; the controller filter is defence-in-depth.

### Users — `/api/users`
| Method | Path | Middleware | Notes |
|--------|------|-----------|-------|
| GET | `/` | verifyToken, isAdmin | Excludes current user; super-admins hidden from non-super-admins |
| PUT | `/:id` | verifyToken, isAdmin | Only super-admins can modify another admin or super admin (403); the same holds for reset-password and delete. A regular admin manages salespersons. **Demotion:** a super admin sends `role: 'admin'` for another super admin → `is_super_admin` becomes false (audited with old/new `is_super_admin`). Refused with 400: yourself, the root super admin (`ROOT_SUPER_ADMIN_USERNAME`), and `role: 'salesperson'` on a super admin (go via admin first). **Deactivation:** `is_active: false` on an active super admin (or together with promotion) is 400 unless the same request demotes them, so the root account and yourself cannot be deactivated |
| POST | `/:id/reset-password` | verifyToken, isAdmin | Rate limited to 20 req/hr |
| DELETE | `/:id` | verifyToken, isAdmin | Cannot delete if has related records; only super-admins can delete an admin; cannot delete super-admins (change them to admin first) |

### Settings — `/api/settings`
| Method | Path | Middleware | Notes |
|--------|------|-----------|-------|
| GET | `/profile` | verifyToken | Current user's profile |
| PUT | `/profile` | verifyToken | Salespersons cannot change username |
| POST | `/change-password` | verifyToken | Requires `currentPassword` |
| GET | `/app` | verifyToken | All key-value app settings |
| PUT | `/app` | verifyToken, isAdmin | Bulk update app settings |

### Audit Logs — `/api/audit-logs`
| Method | Path | Middleware | Notes |
|--------|------|-----------|-------|
| GET | `/` | verifyToken, isSuperAdmin | Paginated log; filterable by userId, action, tableName, date range. A `YYYY-MM-DD` `startDate` / `endDate` is a whole day **in India** (00:00 to 23:59:59.999 IST), not the server's UTC day; an unreadable date is 400 |
| GET | `/filters` | verifyToken, isSuperAdmin | Distinct values for filter dropdowns |

### Customers (credit ledger) — `/api/customers`
All routes are `[verifyToken, isAdmin]`. Balance = `SUM(signed_amount)`. **One concept for corrections: every entry — credit, payment or opening balance — is edited or hard-deleted** (there is no reversal any more). Because delete removes the row, every edit/delete is audited (`LEDGER_ENTRY_UPDATED` / `LEDGER_ENTRY_DELETED`, with the old values incl. type and products). Old `REVERSAL` rows and the entries they cancelled stay as read-only history.
| Method | Path | Notes |
|--------|------|-------|
| GET | `/` | `?search=&include_inactive=true&status=pending\|cleared\|advance&activity=credit_today\|recovery_today&page=&limit=`; search matches name or mobile on the server; `status` filters on the balance (`pending` = owes money, `cleared` = exactly 0 incl. no entries yet, `advance` = paid more than owed i.e. negative; anything else → 400) and applies before paging; `activity` keeps only customers with a `CREDIT_GIVEN` (`credit_today`) or `PAYMENT` (`recovery_today`) entry dated **today in India** (entries cancelled by an old reversal ignored; combines with `status` and `search`; anything else → 400) and adds `today_amount` (that day's credit or recovery total) to each row; returns `{ customers[], total_outstanding, total_advance, pending_count, advance_count, pagination }` — `total_outstanding` sums only the **positive** balances (advances are **not** netted off), `total_advance` is the sum of the negative ones (as a positive number), `pending_count` / `advance_count` count the customers, all over every active customer ignoring search/status; a customer's `balance` is **negative** when they hold an advance; each customer has `created_by_name` (null for customers created before creators were tracked). `total_outstanding` always covers **all** active customers, not just the page |
| POST | `/` | `{ name, mobile }` — **both mandatory**. `mobile`: optional leading `+`, spaces/dashes allowed, 10–15 digits, ≤ 20 chars (trimmed). The schema is **strict**: `opening_balance` / `product_ids` (removed) are rejected with 400, never silently dropped. Stores `created_by` = the signed-in user; active names are unique (case-insensitive, and runs of spaces inside the name collapse to one first, so `Ravi  Kumar` clashes with `Ravi Kumar`; deleted customers do not hold a name). Starts with a zero balance; balances come from ledger entries |
| GET | `/daily-summary` | `?date=YYYY-MM-DD&view=credit\|recovery&page=&limit=` (paged like the ledger, 25 per page; strict date format; default today in India; future → 400). One day's activity per customer: `{ date, rows[{ customer_id, name, mobile, credit_given, recovered, balance_owed }], totals{ credit_given, recovered, balance_owed, advance_held }, total_outstanding, total_advance, pagination }`. Only customers with a credit or payment **dated that day** are listed, **in the admin's customer order** (`display_order`, then name — the same order as `GET /`). `credit_given` = `CREDIT_GIVEN` entries only (an opening balance is not credit given that day); `recovered` = `PAYMENT` entries; entries cancelled by an old reversal are left out of the day's figures. `balance_owed` = that customer's balance **as of the end of that day** (all entries dated ≤ it; **negative** = advance held); `totals` cover **all** customers with activity that day (not just the page) — `totals.balance_owed` and `total_outstanding` add up only the positive balances, `advance_held` / `total_advance` the advances; `total_outstanding` covers **every active customer** as of that day. **`view`** (optional; anything else → 400) narrows the rows (and `pagination`) to customers with a credit (`credit`) or a payment (`recovery`) that day and adds detail to each row: `credit` → `products[{id,name,unit,quantity}]` (merged by product, quantities added up, `quantity` null when none was recorded) + `added_by[]` (usernames); `recovery` → `payment_modes[]` + `added_by[]`. The response echoes `view` (null when absent). `totals.credit_given` / `totals.recovered` always cover the **whole day** (the cards show both whichever view is open); `totals.balance_owed` / `advance_held` cover the customers listed, so they follow the view. Registered before `/:id/*` routes |
| GET | `/daily-summary/by-salesperson` | `?date=YYYY-MM-DD` (same date rules as `/daily-summary`). One day's credit split **by who recorded it**, for the admin Aggregated Credit screen (`services/dailySummaryService.js` `loadDailySummaryBySalesperson`; fixed number of queries whatever the customer count). `{ date, columns[{ key, user_id, name, shift_name, is_active, credit_given, recovered, customers }], rows[{ customer_id, name, mobile, cells{ [column key]: { credit_given, recovered, products[], payment_modes[] } }, credit_given, recovered, balance_owed }], totals{ credit_given, recovered, customers, balance_owed, advance_held }, total_outstanding, total_advance }`. **Columns:** every active salesperson plus any inactive one with entries that day, ordered by shift `display_order` (no shift last), then username; then one `admin` column (key `'admin'`) for entries any admin recorded. Grouped by `created_by` (ledger entries store no shift; the label is the person's current shift). A row's `cells` holds only the columns with activity. Rows follow the admin's customer order (`display_order`, then name), like `/daily-summary`. Same entry rules as `/daily-summary` (only `CREDIT_GIVEN` / `PAYMENT` dated that day, old-reversal-cancelled entries left out), so `totals` match it; `balance_owed` is the customer's real end-of-day balance. Not paged. Registered before `/:id/*` routes |
| GET | `/report` | `?from=&to=&created_by=&page=&limit=` — the **customer credit report**. `from`/`to` strict `YYYY-MM-DD`, default today in India, `from` ≤ `to`, not in the future; `created_by` = a user id (the "added by" filter; invalid → 400). Every `CREDIT_GIVEN` and `PAYMENT` dated in the range (both ends included), oldest first: `{ from, to, created_by, rows[{ …ledger entry fields, customer_id, customer_name, customer_mobile }], pagination, totals{ credit_given, recovered, entries }, filter_options{ users[] } }`. Only `rows` is paged; `totals` cover the whole range. Opening balances and entries cancelled by an old reversal are left out. `filter_options.users` lists everyone who has ever recorded a credit or payment, whatever the filter. Registered before `/:id/*` routes |
| PUT | `/:id` | Mobile only; same rules as create (it cannot be cleared) |
| DELETE | `/:id` | Soft delete; refused unless balance is exactly 0 (a customer holding an **advance** is refused too, with its own message) |
| PATCH | `/reorder` | `{ customerIds: [..] }` — the customers in their new top-to-bottom order (1–2000 unique positive ids, strict; the admin screen sends the whole active list, and only rows whose position changes are written). They are reassigned among the `display_order` positions they already hold, so customers on other pages or hidden by a filter keep their place; an unknown id → 404 and nothing changes. Audited as `CUSTOMER_REORDERED` (`affected_count`). `GET /` sorts by `display_order`, then name; new customers get max + 1 (end of the list). Registered before `/:id/*` |
| POST | `/reset` | **Super admin only** (`isSuperAdmin`). Strict body `{ customer_id }` or `{ all: true }`, plus `confirm: "RESET"`. Permanently deletes every ledger entry of that customer / of every customer (deleted ones included), so the balance is 0; customers are kept. One transaction with the customer rows locked; audited as `CUSTOMER_CREDIT_RESET` with each customer's old balance and entry count. Returns `{ customers_reset, entries_deleted }` |
| PATCH | `/:id/restore` | Re-activates; refused if an active customer holds the name |
| GET | `/:id/ledger` | `?page=&limit=`; returns `{ customer, balance, entries[], pagination, entries_total, filter_options }` with entries **newest first** (page of 25 by default), each with running balance (computed over the full history), `products[{id,name,unit,quantity}]` (`quantity` null on older entries) and `created_by_name`. `balance` is the full total |
| POST | `/entries/bulk` | **Bulk entry** (`services/bulkEntryService.js`): strict `{ type: CREDIT_GIVEN\|PAYMENT, entry_date? (default today, never future), entries[1..50 of { customer_id (unique), amount, payment_mode (payments only, required), note?, products? (credits only), allow_excess? (payments only) }] }`. One transaction, **all or nothing**, each row through `recordLedgerEntry` (same balance rules and audit as a single entry; customers locked in id order). A refused row answers with its usual status and `{ message, customer_id }`. An identical entry (customer, type, amount) by the same user within **5 minutes** is 409 — for admins too. 201 `{ entries[] }` in the order sent |
| POST | `/:id/entries` | `CREDIT_GIVEN` (optional `products[{ product_id, quantity? }]` — every product must be active, `quantity` is optional, > 0, ≤ 3 decimals, in the product's own unit (packet, litre, …), each product once; stored in `customer_ledger_entry_products.quantity`. The older `product_ids[]` form is still accepted and means no quantity; sending both is a 400) or `PAYMENT` (+ `payment_mode`); `note` ≤ 2000 chars. **Excess amount:** a payment that would take the closing balance further below 0 is refused (admins may date it on any day up to today, even before the credit it settles; salespersons may not take the balance below 0 at any date) (400 "Payment exceeds the amount owed…") **unless the body has `allow_excess: true`** — then it is recorded and the extra is kept as an **advance** (negative balance); the audit row gets `excess_kept_as_advance: true`. `allow_excess` is boolean and for payments only (credit → 400); it does nothing when the payment is not actually excess. "Excess" means the entry takes the closing balance (for salespersons, also any earlier date's balance) **lower than it already was**, so a **credit is never excess** (a customer holding an advance can still take goods on credit; the advance is used up first) and **every further payment on a customer who already holds an advance is excess** again |
| GET | `/:id/statement` | Customer statement (admin). Query `from`, `to` (YYYY-MM-DD, default today; 400 if invalid, reversed or future). Returns `{ customer, from, to, opening_balance (everything before from), entries[] (every entry in range incl. opening/old reversal rows, with running_balance), totals { credit_given, received, entries }, closing_balance }`. Not paged. 404 unknown customer |
| PUT | `/:id/entries/:entryId` | Any live entry. Body: any of `amount`, `entry_date`, `note` (≥ 1 field; empty/`null` note clears it), plus `payment_mode` (**payments only**) or `products[{ product_id, quantity? }]` / `product_ids[]` (**credits / opening balance only**; `[]` clears; the list replaces the entry's products *and* quantities; products already on the entry are kept even if switched off since, only newly added ones must be active). 400 if the entry is a legacy `REVERSAL` or was cancelled by one, the date is in the future, or the edit would push the closing balance **further below 0 than it already was** (date order is not checked for admins, so an entry can be moved to any past date; salesperson edits also compare the lowest running balance; so a ledger holding an advance can still have notes/modes edited) — except a **payment** edit sent with `allow_excess: true` (confirmed extra), which skips that check (`allow_excess` on a credit → 400; it alone is not an edit → "Nothing to update"); different message for payments vs credits. 404 if not this customer's entry. Old/new values audited |
| DELETE | `/:id/entries/:entryId` | Any live entry, hard delete (product links cascade). Refused (400) if removing it would push the ledger further below 0 than it already was — e.g. deleting a credit a payment depends on (it would turn that payment into an unconfirmed advance) — and for legacy reversal rows / cancelled entries. Deleting a payment can never fail the balance check. Old values audited |

### Sales credit (salesperson customer credit) — `/api/sales-credit`
All routes are `[verifyToken, isSalesperson]` (`routes/sales-credit.routes.js`, `controllers/sales-credit.controller.js`). A deliberately narrow surface: **read customers, ledger and their own credit report, create entries, and edit / delete their own entries while the date is open — nothing else.**

`GET /api/sales-credit/report?from=&to=&page=&limit=` — the caller's own credit given and payments recovered between two dates (default today; no future date; `from` ≤ `to`): `{ from, to, rows[], pagination, totals: { credit_given, recovered, entries } }`, rows shaped like the admin `GET /api/customers/report` (customer name/mobile, type, mode, products, note). Always limited to `created_by = req.user.id` (a `created_by` query is ignored); no `filter_options`. Shared with the admin report through `services/creditReportService.js` (`loadCreditReport`); the admin `GET /api/customers/report` also returns `by_person: [{ user_id, name, credit_given, recovered, entries }]` for the whole range (ignoring `created_by`, so one person can be chosen from the list).
 There is no customer create/update here, and the admin `/api/customers` routes stay admin-only. Shared logic lives in `services/customerLedgerService.js` (`recordLedgerEntry`, `loadLedgerView`), used by both controllers so the balance rules are identical.
| Method | Path | Notes |
|--------|------|-------|
| GET | `/customers` | `?search=&page=&limit=` — **active** customers only, each `{ id, name, mobile, balance }` (no creator or deleted customers), **in the order an admin set by drag and drop** (`display_order`, then name); salespersons cannot reorder; `{ customers[], pagination }` |
| GET | `/customers/:id/ledger` | Same payload as the admin ledger (`balance`, `entries[]` newest first with running balance, paging, `filter_options`) but `customer` is reduced to `{ id, name, mobile }`; a deleted customer is 404 |
| GET | `/daily-summary` | Same query and payload as the admin `/api/customers/daily-summary` (shared `services/dailySummaryService.js` `loadDailySummary`), but **active customers only** and **only the credit / payment entries the calling salesperson recorded** (`created_by = req.user.id`; other users' entries are left out of `credit_given` / `recovered`, and a customer with none of theirs that day is not listed). `balance_owed`, `total_outstanding` and `total_advance` stay the customers' real balances. Rows keep `added_by` in the `credit` / `recovery` views. Read-only. Registered before `/customers/:id/*` |
| POST | `/customers/:id/entries` | Strict body `{ type: CREDIT_GIVEN\|PAYMENT, amount, payment_mode? (payments, required), note?, products? (credits only), entry_date? (YYYY-MM-DD, default today, never in the future → 400) }` — any other field (`created_by`, `product_ids`, …) is a 400; the one optional flag is `allow_excess` (boolean, payments only — credit → 400). **Dated today (India) unless `entry_date` is given**; **403 once the shift's `credit_locked` is set for the entry's date (`ShiftLock`; a stock-only lock does not block it) or that day is locked (`InventoryLock`, set by an admin or the auto-lock) — past dates included** — an admin unlocking re-opens it (reads stay available); a payment above what is owed is refused **unless `allow_excess: true`**, then the extra is kept as an **advance** (negative balance) and the audit row gets `excess_kept_as_advance: true` — same rule as the admin endpoint; an identical entry (same customer, type, amount) by the same user within 60 s is refused with 409; limited to 20 entries/minute **per user** (429; `SALES_CREDIT_RATE_LIMIT` raises it on a test environment, unset in production). Audited with `source: 'salesperson'`, `created_by` = the caller |
| POST | `/entries/bulk` | Same body and behaviour as `POST /api/customers/entries/bulk`, with the salesperson rules of the single create: auto-lock, **403** when the date is locked for the shift, `source: 'salesperson'`. One batch counts as **one** request against the 20/minute limit |
| PUT / DELETE | `/customers/:id/entries/:entryId` | **Own entries only** (`created_by` = caller, else 403). Allowed while the entry's date is open: not `credit_locked`, day not locked; today, or an earlier date an admin has unlocked (a `ShiftLock` row with `credit_locked` false, or a manual day unlock) — otherwise 403. PUT body is strict: any of `amount`, `entry_date` (never future → 400), `note`, `payment_mode`, `products[]`, plus `allow_excess`. Moving an entry needs **both** its current and new date open by the rule above (else 403 `Cannot move this entry to …`). Same balance rules, audit (`source: 'salesperson'`) and 20/minute limiter as above. The ledger's entries carry `can_edit` |

Ledger column filters (`utils/ledgerFilters.js`, query params on `GET /:id/ledger`): `type` (OPENING|CREDIT_GIVEN|PAYMENT|REVERSAL), `from` / `to` (YYYY-MM-DD, inclusive), `product_id`, `created_by` (user id), `q` (note contains, case-insensitive, max 100 chars), `min_amount` / `max_amount` (absolute amount, so payments match on size). Blank values are ignored; invalid values or `from > to` / `min > max` return 400. Filters are applied **after** running balances are computed over the full history, so a filtered row keeps its true balance and `balance` stays the full total. `pagination.total` is the filtered count, `entries_total` the unfiltered one, and `filter_options` (`{ users[], products[] }`) lists only people/products present in that ledger.

Pagination contract (`utils/pagination.js`, same as audit logs): 1-based `page`, `limit` default 25 / max 100, response block `{ total, page, limit, totalPages }`; a page past the end is clamped to the last page.

### Crash reports
| Method | Path | Middleware | Notes |
|--------|------|-----------|-------|
| POST | `/api/errors/client` | — (public; 30 / hour; `controllers/client-errors.controller.js`) | `{ message, stack?, page?, version?, device? }`. Logs `Client error` and posts a crash card. Over the limit it still answers 200. The username is added when the request carries a valid session |

### Shifts & Health
| Method | Path | Middleware | Notes |
|--------|------|-----------|-------|
| GET | `/api/shifts` | verifyToken | All shifts ordered by `display_order` |
| GET | `/health` | — | Returns `{ status, uptime, version, commit, builtAt }`; queries `SELECT 1` to verify DB |

---

## 9. Core Business Logic

### 9.1 Shift → Column Mapping (`services/shiftStock.js`)
```js
function shiftStockField(displayOrder) {
    if (displayOrder === 1) return 'stock_5am';     // Morning
    if (displayOrder === 2) return 'stock_12pm';    // Midday
    return 'stock_3pm';                             // Evening (is_last_shift) intake
}
```
- Midday shift (display_order 2) also writes `stock_3pm` for the 3PM received quantity
- Evening intake is stored in `stock_3pm`; every shift's *closing* quantity is stored in `night_stock`
- Only midday shift (`display_order > 1 && !is_last_shift`) can record `route_return`
- Only the last (Evening) shift's `night_stock` propagates to next day's opening stock; earlier shifts' `night_stock` is the hand-off to the next shift

### 9.2 Opening Stock Propagation
Function: `propagateOpeningStockFromLastShift(date)` in `services/openingStockService.js`

Trigger: Called when `POST /api/inventory/lock/:date` OR when last shift submits with `finalize=true`

Algorithm:
1. Find shift where `is_last_shift = true`
2. Find all users in that shift
3. Fetch their `DailyInventory` rows for `date` where `is_system_row = false`
4. Sum `night_stock` per `product_id`
5. Upsert `DailyInventory` rows for **next day** with:
   - `opening_stock = sum`
   - `created_by = SYSTEM_USER_ID` (1)
   - `is_system_row = true`
   - All stock fields = 0

**Atomicity:** The lock upsert + propagation upserts run in a single `prisma.$transaction`. Failure rolls back entirely.

### 9.3 Opening Stock Computation for Earlier Shifts
Function: `computeOpeningStockMap(targetDate, shift)` in `services/openingStockService.js`

- **Morning shift (display_order = 1):** Opening stock from system row (previous day's propagation)
- **Later shifts:** Opening stock = previous shift's `night_stock` (only if previous shift is locked/finalized)
- **Previous shift not finalized:** Opening stock is null — UI shows "—", calculations are blocked

### 9.4 Finalization Chain Validation
Before allowing `finalize=true` from a non-first-shift user:
1. Check `ShiftLock` for `(date, previousShiftId)` — must be `is_locked = true`
2. If not locked → throw `AppError('Previous shift not yet finalized', 400)`

### 9.5 Rate Resolution (`utils/ratesHelper.js`)
Function: `getRatesMapForDate(date)` → `{ [product_id]: rateRow }`

Algorithm:
1. Fetch all rates where `effective_date <= end of day`
2. Sort by `effective_date DESC`, `is_current DESC`, `id DESC`
3. Normalize dates to calendar day
4. Deduplicate: first entry per `product_id` wins

**Always use this function.** Never build custom rate lookup logic in controllers.

### 9.6 Inventory Stats (`utils/calculations.js`)
Function: `calculateInventoryStats(item, sellingPrice, purchasePrice)`

```
totalFlow    = opening_stock + stock_5am + stock_12pm + stock_3pm + route_return
soldQty      = totalFlow - night_stock
totalSales   = soldQty × sellingPrice
totalProfit  = soldQty × (sellingPrice - purchasePrice)
```

### 9.7 Auto-Lock Mechanism
One rule, in `services/autoLockService.js` (`autoLockDate`): at `AUTO_LOCK_HOUR` (1 AM India) every earlier date is closed for salespersons.
- Action (one transaction): lock the day, propagate opening stock, lock **every shift's stock and customer credit** (`locked_by` null), whether or not anyone submitted; audit `AUTO_LOCKED`
- An admin unlock (day or shift) holds **until the next 1 AM India**, then it is closed again (judged by the lock row's `updated_at`). Shift rows are created when the job locks the day; on a day already locked, only existing rows are re-closed
- Triggers: before every salesperson write (stock save, credit create / edit / delete), on `GET /lock/:date` and `GET /lock/shift-lock/:date`, at server startup and once after each 1 AM (`scripts/lock-previous-dates.js`, timer in `index.js`). Enforcement never depends on the timer

---

## 10. Constants (`utils/constants.js`)

| Constant | Value | Do NOT Change Without Migration |
|----------|:-----:|:---:|
| `SYSTEM_USER_ID` | 1 | Yes — hardcoded FK in DB rows |
| `MIN_PASSWORD_LENGTH` | 8 | No |
| `BCRYPT_ROUNDS` | 10 | No |
| `JWT_EXPIRES_IN` | 7200 (2 hrs) | No |
| `AUTO_LOCK_HOUR` | 1 (1 AM India) | No |
| `MFA_PENDING_EXPIRES_IN` | 300 (5 min) | No |
| `MFA_BACKUP_CODE_COUNT` | 8 | No |

---

## 11. Auth Cookie Configuration (`auth.controller.js`)

```js
const cookieOptions = {
    httpOnly: true,
    secure: NODE_ENV === 'production',         // HTTPS only in prod
    sameSite: NODE_ENV === 'production' ? 'none' : 'lax',  // cross-origin in prod
    maxAge: JWT_EXPIRES_IN * 1000             // milliseconds
};
```

The JWT is also returned in the response body as `accessToken` for the frontend to store in localStorage and attach via the `Authorization` header. Both channels are supported; the header takes precedence in `verifyToken`.

---

## 12. Logging (`config/logger.js`)

A crash (uncaught exception or unhandled rejection) is logged by `config/crashLogging.js` and flushed to Loki before
the process exits with code 1. Call `logger.flushBeforeExit()` before any other `process.exit()`.

**Always use the Winston logger. Never `console.log` in server code.**

```js
const logger = require('../config/logger');

logger.info('Server started on port 5001');
logger.warn('Rate limit approaching for user', { userId: req.user.id });
logger.error('Unexpected DB failure', { error: err.message, stack: err.stack });
logger.debug('Propagating stock for date', { date });   // dev only
// HTTP requests: logged automatically via Morgan
```

| Level | When to Use |
|-------|------------|
| `error` | Unexpected errors, crashes, unhandled Prisma failures |
| `warn` | Recoverable issues, approaching limits, deprecated usage |
| `info` | Server lifecycle events, important state transitions |
| `http` | HTTP requests (Morgan handles this automatically) |
| `debug` | Development verbose output, intermediate values |

Log files rotate at 5 MB, keep 5 files max:
- `logs/error.log` — errors only
- `logs/combined.log` — all levels

### Grafana Loki (optional)

Set `LOKI_URL`, `LOKI_USER` and `LOKI_TOKEN` (a token with `logs:write`) and `config/lokiTransport.js` also sends `request` lines, `runtime` lines (CPU and memory once a minute, with the build `version` and `commit`, `config/runtimeStats.js`), `audit` lines, `dailyTotals` lines, warnings and errors (not other `info` logs) to Loki with the labels `app="daily-counter-sales-vmd-server"` and `env` (`LOKI_ENV`, else `NODE_ENV`). Matched API routes are also a `route` label.

- **Audit lines** (`utils/auditLine.js`): `createAuditLog` writes one per audit record (who, what, business date, old and new values; no mobile numbers). A transaction that records audit rows must use `auditedTransaction()` instead of `prisma.$transaction()`, so a rolled-back change leaves no line.
- **Daily totals** (`services/dailyTotals.js`): today's figures read from the database at start-up, every 10 minutes and after a change. Use the latest value; never add the lines up.
- **Alerts** go to Slack, not Grafana: see below.

### Slack alerts (optional)

On when `SLACK_ERROR_ALERTS_ENABLED=true` and `SLACK_ALERT_WEBHOOK_URL` (or `SLACK_WEBHOOK_URL`) is set. `utils/errorAlerts.js` builds the cards:

- **Every 4xx and 5xx response**, with masked bodies. A repeat of the same status, method and route within 5 minutes is counted and sent as one follow-up; 4xx cards are capped at 20 a minute.
- **Server started / stopping**, and **frontend crashes** (at most 10 a minute).
- **Risky changes** (`utils/riskAlerts.js`): accounts and MFA, settings, prices, removed products and categories, reopened past days and shifts, deleted customers, balance resets, deleted credit entries and edits to their amount or date. `utils/auditLine.js` checks every audit record; inside `auditedTransaction()` the card is held until commit. Stock saves have no audit record, so `services/stockEntryService.js` calls `savedStock()` / `flagStockSave()`: more left than available on submit, received stock wiped or more than halved, or stock changed for a date before yesterday. Also: a new credit / payment dated before yesterday, of ₹5000 or more (`LARGE_AMOUNT_ALERT` changes the limit, 0 turns it off) or above what was owed; a selling price below cost; 5 failed sign-ins (password or MFA) on one account within 10 minutes, or any attempt on a deactivated account (counted in memory, so a restart resets it); and shifts not submitted when yesterday is auto-locked. More than 3 cards of one kind from one save (bulk entry) are sent as one card listing them (`groupRisks`).

A card never delays or fails a request. Set `GRAFANA_DASHBOARD_URL` to link each card to the dashboard.

A failed batch is dropped, and the last few seconds before a shutdown or crash may not arrive. Dashboard: `docs/grafana/daily-counter-sales-vmd.json`.

Bodies are cut at 2000 characters; passwords, tokens, MFA codes and secrets, backup codes and mobile numbers are masked (`utils/maskBody.js`). They still hold business data such as customer names and amounts, which goes wherever the logs go. A new secret field must match `maskBody`'s list.

---

## 13. Testing (`tests/playwright/`)

**Run:** `npm test` (sequential, single worker) · `npm run test:coverage` (same + c8 coverage gate, used by CI)

Coverage gate (`.c8rc.json`): lines/statements ≥ 68 %, functions ≥ 77 %, branches ≥ 70 %. Current: ~77 % lines, 81 % branches, 85 % functions. It was 95 / 90 / 80, then 78 / 78 / 70, as endpoint-behaviour and low-value tests were removed in favour of `server/automation-api`. **A mocked test earns its place only if it adds business value a live API test cannot give** (failure injection / rollback, frozen clock, startup scripts, MFA, rate limits, pure maths, data the API can no longer create). Never add a mocked test just to lift the gate; raise the gate only when matching valuable tests exist.

`package.json` `overrides` pins `c8` → `test-exclude`'s `glob` (^15.0.20) and `minimatch` (^11.0.13) to patched versions (npm audit advisories; `npm audit fix --force` would downgrade c8 to 9). Remove the override once a c8 release ships those versions itself.

Tests run the real Express app **in-process against a mocked Prisma client** — no database needed. Two styles:

| Style | Files | Purpose |
|-------|-------|---------|
| Failure injection, clock and startup | `app`, `catalog`, `inventory-logic`, `rates-logic`, `rate-sheet`, `settings-audit-locks`, `scripts`, `sales-credit` `.spec.js` | What a live server cannot be made to do: atomic lock + propagation rollback, product + rate in one transaction, a failed rate write leaves the old rate, rate backdating judged by the India date (frozen just after IST midnight), auto-lock with a frozen India clock (before 1 AM, today, fresh vs expired unlock), startup scripts, CORS from `CLIENT_URL`, rate limits, role re-check on DB failure, scheduled-rate replacement rules, login answers that hide whether an account exists, shift states a shared database cannot hold (a shift with no users) |
| Old data and customers | `customers`, `customer-credit-aggregate`, `ledger-filters` `.spec.js` | Legacy `REVERSAL` / `OPENING` rows and creator-less customers the API can no longer create; ledger filter edge cases |
| MFA | `mfa.spec.js` | Needs live TOTP codes; stays mocked by decision |
| Slack alerts | `error-alerts`, `risk-alerts`, `alerts-wiring` `.spec.js` | Which responses, crashes and changes post a card, masking and limits; a live run would post to a real channel |
| Request log and Loki | `request-logging`, `runtime-stats`, `crash-logging` `.spec.js` | Log line shape, masking, what is shipped, CPU / memory sampling; none of it is visible through the API |
| Pure units | `unit-utils.spec.js` | `calculateInventoryStats`, ledger maths, rate resolution, schemas, middleware, `limitFromEnv`, dates |
| Cross-cutting | `access-control.spec.js` (every route × every guard, super-admin re-check on DB failure; **fails if a route is added without a row**) | The pre-merge guard against an unprotected route. Bad / forged / expired tokens are middleware units (`unit-utils`) and live (`security`) |

Endpoint behaviour (status codes, validation, happy paths, flows) lives in `automation-api/` as live tests, not here.

**Rules**
- New endpoint ⇒ add a row to `ROUTES` in `access-control.spec.js` **and** behaviour tests; the route-inventory test fails otherwise.
- Business-logic change ⇒ update the matching live spec in `automation-api/` in the same commit (and a mocked one only if it covers that logic).
- Per-suite env vars (e.g. `SLACK_WEBHOOK_URL` or `SLACK_ERROR_ALERTS_ENABLED`) go through `setupSuite(defaults, { env })` — never assign `process.env` at module top level (Playwright loads every spec file up front, so it would leak into all suites).
- Money assertions use exact values worked out by hand in the test, not values read back from the code under test.

**Test helpers:** `tests/helpers/` — `create-mock-prisma.js` (model/method surface), `test-setup.js` (`setupSuite`, token factories incl. `makeToken(id, role)`).

---

## 14. Scripts (`scripts/`)

| Script | When It Runs | What It Does |
|--------|:---:|---------|
| `seed-super-admin.js` | Server startup (`index.js`) | Idempotently creates/updates the super admin from `ROOT_SUPER_ADMIN_USERNAME` / `ROOT_SUPER_ADMIN_PASSWORD` (both required). Uses the shared `lib/prisma` client and disconnects only when run on its own |
| `lock-previous-dates.js` | Server startup (`index.js`) | Locks all past unlocked dates + propagates stock |
| `copy-prod-data.js` | Manual (dev only) | Copies production data for local debugging. Empties the target first, so it refuses to run unless `DATABASE_URL` is on this machine |

`copy-prod-data.js` (two databases at once) and `prisma/seed.js` are the only places that build their own `PrismaClient`.

`lock-previous-dates.js` is idempotent. Running it multiple times is safe.

---

## 15. Error Handling Decision Tree

```
Is this an invalid input from the user/client?
  → throw new AppError('message', 400)

Is this a resource the user requested that doesn't exist?
  → throw new AppError('Resource not found', 404)

Is this a permission violation?
  → throw new AppError('message', 403)   [or let middleware handle it]

Is this a business rule violation (e.g., previous shift not locked)?
  → throw new AppError('message', 400)

Is this an unexpected infrastructure failure (DB down, etc.)?
  → do NOT throw AppError; let the error propagate naturally
  → asyncHandler catches it → global handler logs it → 500 returned to client
```

---

*Keep this document current. If you change any controller, route, schema, or business rule, update this file in the same commit.*
