# CLAUDE.md — Server

Node.js / Express 5 backend for the Daily Sales Counter. Runs on port 5001.

---

## Middleware Stack (in order, defined in `app.js`)

1. `helmet()` — sets secure HTTP headers
2. `cors(corsOptions)` — whitelist from `CLIENT_URL` env var (comma-separated), `credentials: true`
3. `morgan('combined')` — HTTP request logging piped into Winston
4. `rateLimit` — 5000 req / 15 min on all `/api/*` routes
5. `rateLimit` (stricter) — 20 req / hr on `/api/auth/login` only
6. `cookieParser()` — parses httpOnly cookies
7. `express.json()` — parses JSON body

**Global error handler** (end of `app.js`):
- `err.isOperational === true` → send `err.statusCode` + `err.message` to client
- Prisma error codes: `P2002` → 400 "already exists", `P2025` → 404 "not found", `P2003` → 400 "has associated data"
- Everything else → log internally, return generic 500 (stack trace included in `development`)

---

## API Routes Reference

### Auth — `/api/auth`
| Method | Path | Auth | Role | Description |
|--------|------|------|------|-------------|
| POST | `/register` | verifyToken | admin | Create a new user |
| POST | `/login` | — | — | Authenticate; sets httpOnly cookie + returns `accessToken` |
| POST | `/logout` | — | — | Clears httpOnly cookie |

### Products — `/api/products`
| Method | Path | Auth | Role | Description |
|--------|------|------|------|-------------|
| GET | `/` | verifyToken | any | List all products (with category) |
| GET | `/:id` | verifyToken | any | Get single product |
| POST | `/` | verifyToken | admin | Create product |
| PUT | `/:id` | verifyToken | admin | Update product |
| DELETE | `/:id` | verifyToken | admin | Soft-delete (sets `is_active = false`) |
| PATCH | `/reorder` | verifyToken | admin | Bulk update `display_order` (atomic transaction) |

### Categories — `/api/categories`
| Method | Path | Auth | Role | Description |
|--------|------|------|------|-------------|
| GET | `/` | verifyToken | any | List all categories |
| POST | `/` | verifyToken | admin | Create category |
| PUT | `/:id` | verifyToken | admin | Update category |
| DELETE | `/:id` | verifyToken | admin | Delete / deactivate; cascades to products |
| PATCH | `/reorder` | verifyToken | admin | Bulk update `display_order` |

### Rates — `/api/rates`
| Method | Path | Auth | Role | Description |
|--------|------|------|------|-------------|
| GET | `/` | verifyToken | any | List rates (non-admins see current only) |
| POST | `/` | verifyToken | admin | Create rate entry with `effective_date` |
| PUT | `/:id` | verifyToken | admin | Update rate (backdating allowed for admins) |
| DELETE | `/:id` | verifyToken | admin | Deactivate rate (`is_current = false`) |

### Inventory — `/api/inventory`
| Method | Path | Auth | Role | Description |
|--------|------|------|------|-------------|
| GET | `/daily/:date` | verifyToken | any | Shift-aware daily inventory for current user |
| GET | `/daily/:date/aggregate` | verifyToken | any | Admin aggregated view across all shifts |
| GET | `/daily/:date/shifts-summary` | verifyToken | any | Per-shift summary for a date |
| GET | `/range/aggregate` | verifyToken | any | Aggregated inventory across a date range (`?from=&to=`) |
| POST | `/daily` | verifyToken | any | Upsert inventory entries for a date/shift |

### Inventory Locks — `/api/inventory/lock`
| Method | Path | Auth | Role | Description |
|--------|------|------|------|-------------|
| GET | `/:date` | verifyToken | any | Get day-level lock status |
| POST | `/:date` | verifyToken | admin | Lock entire day; triggers opening stock propagation |
| DELETE | `/:date` | verifyToken | admin | Unlock entire day |
| GET | `/shift-lock/:date` | verifyToken | any | Get shift-lock status for all shifts on a date |
| POST | `/shift-lock/:date/:shiftId` | verifyToken | admin | Lock a specific shift |
| DELETE | `/shift-lock/:date/:shiftId` | verifyToken | admin | Unlock a specific shift |

### Reports — `/api/reports`
| Method | Path | Auth | Role | Description |
|--------|------|------|------|-------------|
| GET | `/daily/:date` | verifyToken | any | Daily financial summary (sales, profit, stock) |
| GET | `/daily/:fromDate/:toDate` | verifyToken | any | Date-range financial report |
| GET | `/salespersons/:fromDate/:toDate` | verifyToken | any | Per-salesperson breakdown over date range |

### Users — `/api/users`
| Method | Path | Auth | Role | Description |
|--------|------|------|------|-------------|
| GET | `/` | verifyToken | admin | List all users |
| PUT | `/:id` | verifyToken | admin | Update user (role, shift, active status) |
| POST | `/:id/reset-password` | verifyToken | admin | Reset user password (20 req/hr limiter) |
| DELETE | `/:id` | verifyToken | admin | Delete user (cannot delete super-admin) |

### Settings — `/api/settings`
| Method | Path | Auth | Role | Description |
|--------|------|------|------|-------------|
| GET | `/profile` | verifyToken | any | Get current user's profile |
| PUT | `/profile` | verifyToken | any | Update username / mobile |
| POST | `/change-password` | verifyToken | any | Change own password (requires current password) |
| GET | `/app` | verifyToken | any | Get all app settings (key-value pairs) |
| PUT | `/app` | verifyToken | admin | Update app settings |

### Shifts — `/api/shifts`
| Method | Path | Auth | Role | Description |
|--------|------|------|------|-------------|
| GET | `/` | verifyToken | any | List all shifts ordered by `display_order` |

### Health
| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Returns `{ status, uptime }`; queries `SELECT 1` to verify DB |

---

## Prisma Schema (`prisma/schema.prisma`)

### `Shift`
```
id            Int      PK autoincrement
name          String   unique
login_time    String
display_order Int      default 0
is_last_shift Boolean  default false
```
Relations: `users[]`, `inventory[]`, `shift_locks[]`

### `User`
```
id             Int      PK autoincrement
username       String   unique
password_hash  String
mobile         String?
role           String   default "user"   -- values: 'admin' | 'salesperson'
shift_id       Int?     FK → Shift
is_super_admin Boolean  default false
is_active      Boolean  default true
created_at     DateTime
updated_at     DateTime @updatedAt
```
Relations: `shift?`, `audit_logs[]`, `inventory_entries[]`, `inventory_locks[]`, `shift_locks[]`

### `Category`
```
id            Int      PK autoincrement
name          String   unique
description   String?
is_active     Boolean  default true
display_order Int      default 0
created_at    DateTime
updated_at    DateTime @updatedAt
```
Relations: `products[]`

### `Product`
```
id            Int      PK autoincrement
name          String
type          String?
unit          String?
is_active     Boolean  default true
display_order Int      default 0
created_at    DateTime
updated_at    DateTime @updatedAt
category_id   Int?     FK → Category
```
Relations: `inventory[]`, `category?`, `rates[]`

### `RateSheet`
```
id             Int      PK autoincrement
product_id     Int      FK → Product
purchase_price Decimal(10,2)
selling_price  Decimal(10,2)
effective_date DateTime
is_current     Boolean  default true
created_at     DateTime
```
Index: `[product_id, effective_date]`

### `DailyInventory`
```
id            Int      PK autoincrement
product_id    Int      FK → Product
date          DateTime @db.Date
opening_stock Decimal(10,2)?
stock_5am     Decimal(10,2)  default 0   -- morning shift received
stock_12pm    Decimal(10,2)  default 0   -- midday shift received
stock_3pm     Decimal(10,2)  default 0   -- 3PM stock (sent by midday shift)
route_return  Decimal(10,2)  default 0
night_stock   Decimal(10,2)  default 0   -- closing stock
total_stock   Decimal(10,2)  default 0
remaining     Decimal(10,2)  default 0
created_at    DateTime
updated_at    DateTime @updatedAt
created_by    Int      default 1   FK → User
is_system_row Boolean  default false   -- true = propagated by system
shift_id      Int?     FK → Shift
```
Unique: `[product_id, date, created_by, is_system_row]`
Indexes: `[date]`, `[date, is_system_row]`, `[product_id, date]`, `[date, shift_id]`

### `ShiftLock`
```
id         Int      PK autoincrement
date       DateTime @db.Date
shift_id   Int      FK → Shift
is_locked  Boolean  default false
locked_by  Int?     FK → User
locked_at  DateTime?
created_at DateTime
updated_at DateTime @updatedAt
```
Unique: `[date, shift_id]`; Index: `[date]`

### `InventoryLock`
```
id         Int      PK autoincrement
date       DateTime unique
is_locked  Boolean  default false
locked_by  Int?     FK → User
locked_at  DateTime?
created_at DateTime
updated_at DateTime @updatedAt
```

### `AuditLog`
```
id         Int      PK autoincrement
user_id    Int      FK → User
action     String
table_name String
record_id  Int?
old_values String?
new_values String?
timestamp  DateTime default now()
```
Indexes: `[user_id]`, `[timestamp]`

### `AppSettings`
```
id            Int      PK autoincrement
setting_key   String   unique
setting_value String
description   String?
updated_by    Int?
created_at    DateTime
updated_at    DateTime @updatedAt
```

---

## Auth Middleware (`middleware/auth.middleware.js`)

### `verifyToken`
Extracts JWT from (in priority order):
1. `req.cookies.token` — httpOnly cookie set at login
2. `Authorization: Bearer <token>` header
3. `x-access-token` header (legacy)

Sets `req.user = { id, role, is_super_admin }`. Returns 403 if missing, 401 if invalid/expired.

### `isAdmin`
Checks `req.user.role === 'admin'`. Returns 403 if not.

### `isSuperAdmin`
Checks `req.user.role === 'admin' && req.user.is_super_admin === true`. Returns 403 if not.

---

## Zod Validation Schemas (`utils/validate.js`)

All schemas live in the `schemas` object. Use `validate(schemas.xxx, req, res)` — returns parsed data or sends 400 and returns `null` (caller must `return` immediately).

| Schema | Fields |
|--------|--------|
| `login` | `username` (min 1), `password` (min 1) |
| `register` | `username` (1–100), `password` (min 8), `mobile?` (max 20), `role?` enum('admin','salesperson'), `shift_id?` int nullable |
| `createProduct` | `name` (1–255), `category_id?` int nullable, `type?` (max 100), `unit` (1–50) |
| `updateProduct` | all optional: `name`, `category_id`, `type`, `unit`, `is_active` bool |
| `createCategory` | `name` (1–255), `description?` (max 500) |
| `updateCategory` | all optional: `name`, `description`, `is_active` bool |
| `createRate` | `product_id` int positive, `purchase_price` ≥0, `selling_price` ≥0, `effective_date` string |
| `updateRate` | all optional: `purchase_price`, `selling_price`, `effective_date`, `is_current` bool |
| `upsertInventory` | `date` (YYYY-MM-DD), `finalize?` bool default false, `items[]` min 1 — each: `product_id` (int or numeric string), `stock_received?`, `stock_3pm_received?`, `route_return?`, `night_stock?` |
| `resetPassword` | `password` (min 8) |
| `changePassword` | `currentPassword` (min 1), `newPassword` (min 8) |
| `updateUser` | all optional: `username` (1–100), `mobile` (max 20), `role` enum, `shift_id` nullable, `is_active` bool |
| `updateProfile` | all optional: `username` (1–100), `mobile` (max 20) |
| `updateAppSettings` | `z.record(string, unknown)` — any key/value pairs |
| `reorderProducts` | `productOrders[]` min 1 — each: `id` int positive, `display_order` int ≥0 |
| `reorderCategories` | `categoryOrders[]` min 1 — each: `id` int positive, `display_order` int ≥0 |

### `parseId(value, name?)`
Parses a route param string to a positive integer. Throws `AppError(400)` if invalid. Always use instead of raw `parseInt` on route params.

---

## Utility Functions

### `utils/calculations.js` — `calculateInventoryStats(item, sellingPrice, purchasePrice)`
Computes derived inventory fields from a `DailyInventory` row:
```
totalFlow  = opening_stock + stock_5am + stock_12pm + stock_3pm + route_return
soldQty    = totalFlow - night_stock
totalSales = soldQty * sellingPrice
totalProfit = soldQty * (sellingPrice - purchasePrice)
```

### `utils/ratesHelper.js` — `getRatesMapForDate(date)`
Returns `{ [product_id]: rateRow }` — the most recent rate effective on or before `date`.
- Fetches all rates with `effective_date <= date` (end of day)
- Sorts in-memory normalizing to calendar day (removes time-of-day noise)
- Deduplicates: first entry per `product_id` wins (highest date → `is_current` → highest `id`)

### `utils/AppError.js`
```js
throw new AppError('message', statusCode);  // sets isOperational = true
```
Operational errors (404, 400, 403) are sent directly to client. Non-operational errors are logged and return generic 500.

### `utils/constants.js`
| Constant | Value | Purpose |
|----------|-------|---------|
| `SYSTEM_USER_ID` | 1 | Reserved ID for system-generated inventory rows |
| `MIN_PASSWORD_LENGTH` | 8 | Enforced on register/reset/change |
| `BCRYPT_ROUNDS` | 10 | Password hashing cost |
| `JWT_EXPIRES_IN` | 7200 | Token lifetime in seconds (2 hrs) |
| `AUTO_LOCK_HOUR` | 1 | Hour (India time) after which previous day auto-locks |

---

## Key Business Logic

### Shift → Stock Column Mapping
Each shift writes to a specific column in `DailyInventory`:
- `is_last_shift = false`, `display_order = 0` (Morning) → `stock_5am`
- `is_last_shift = false`, `display_order = 1` (Midday) → `stock_12pm` (+ `stock_3pm` for 3PM received)
- `is_last_shift = true` (Evening) → `night_stock` column is the primary field

The controller function `shiftStockField(shift)` resolves which column to write based on the user's assigned shift.

### Opening Stock Propagation
When a day is locked (`POST /api/inventory/lock/:date`):
1. Identifies which shift has `is_last_shift = true`
2. Finds all users belonging to that shift
3. Groups `night_stock` by `product_id` for those users (excludes `is_system_row = true`)
4. Creates/updates `DailyInventory` rows for the next day with `opening_stock = sum(night_stock)` and `is_system_row = true`, `created_by = SYSTEM_USER_ID`

### Shift Locking vs Day Locking
- **Shift lock** (`ShiftLock`): Prevents editing a specific shift for a date. Checked per-salesperson.
- **Day lock** (`InventoryLock`): Locks entire day. Triggers opening stock propagation to next day.
- **Auto-lock**: On server startup and at `AUTO_LOCK_HOUR` (1 AM India time), previous dates are automatically locked via `scripts/lock-previous-dates.js`.

### Rate Resolution
`getRatesMapForDate(date)` is used in reports and inventory aggregation to get prices effective on a given day. Never use raw DB queries — always use this helper to ensure correct historical rate lookup.

---

## Error Handling Pattern

```js
// In controllers — always use asyncHandler wrapper
const asyncHandler = require('../middleware/asyncHandler');

module.exports.myAction = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id, 'Product ID');     // throws AppError on invalid
    const data = validate(schemas.createProduct, req, res);
    if (!data) return;                                    // validate() already sent 400

    const result = await prisma.product.findUnique({ where: { id } });
    if (!result) throw new AppError('Product not found', 404);  // operational error

    res.json(result);
});
```

Never use `try/catch` in controllers — `asyncHandler` catches all errors and forwards them to the global error handler.

---

## Logger (`config/logger.js`)

Winston instance with custom levels:
| Level | Color | Use |
|-------|-------|-----|
| `error` | red | Unhandled errors, crashes |
| `warn` | yellow | Unexpected but recoverable |
| `info` | green | Server startup, important events |
| `http` | magenta | HTTP requests (via Morgan) |
| `debug` | blue | Dev-only verbose logging |

Transports:
- Console: `debug` level in dev, `info` in production (colorized)
- File `logs/error.log`: `error` level only (5MB rotation, 5 files max)
- File `logs/combined.log`: all levels (5MB rotation, 5 files max)

Morgan is piped into `logger.stream` → logs at `http` level.

---

## Test Structure (`tests/playwright/`)

11 spec files, run with `npm test` (single worker, sequential):

| Spec | What it tests |
|------|---------------|
| `health.spec.js` | `/health` endpoint DB connectivity |
| `auth.spec.js` | Login, register, logout, role enforcement |
| `products.spec.js` | CRUD, reorder, soft-delete, auth guards |
| `categories.spec.js` | CRUD, reorder, cascade deactivation |
| `rates.spec.js` | Create, update, deactivate, historical lookup |
| `inventory.spec.js` | Upsert, daily view, aggregate, range, finalization |
| `inventory-lock.spec.js` | Day lock/unlock, shift lock/unlock, propagation |
| `users.spec.js` | List, update, reset password, delete, super-admin protection |
| `settings.spec.js` | Profile update, change password, app settings |
| `shifts.spec.js` | List shifts |
| `reports.spec.js` | Daily report, date range, salesperson report |

Test helpers in `tests/helpers/`: mock Prisma client + test server setup.

---

## DB Access Rule

Always import the singleton: `const prisma = require('../lib/prisma');`
Never `new PrismaClient()` — that leaks connections.
