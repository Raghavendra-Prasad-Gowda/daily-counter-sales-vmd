# CLAUDE.md — Client (Frontend)

> **Scope:** This document governs all engineering decisions for the `client/` directory.
> It supplements the root `CLAUDE.md`. Both documents apply simultaneously.
> Always read the root CLAUDE.md first.

---

## 1. Runtime & Dev Server

- **Framework:** React 19
- **Build tool:** Vite
- **Dev server:** `http://localhost:5173`
- **Production:** Vercel (static hosting, SPA routing via `vercel.json`)
- **Entry point:** `src/main.jsx` → mounts `<App />` into `#root`

---

## 2. Application Architecture

```
src/
├── App.jsx                 # Route tree, ProtectedRoute, AdminRoute, SalespersonRoute, SuperAdminRoute
├── main.jsx                # React entry point (starts error reporting)
├── VersionChecker.jsx      # Prompts a reload when a newer build is deployed
│
├── context/AuthContext.jsx # Global auth state — the ONLY auth state source
├── api/axios.js            # Shared Axios instance — the ONLY HTTP client
│
├── pages/                  # Route-level components
│   ├── Login, Dashboard, DailyInventory, AggregatedInventory, SalespersonBreakdown
│   ├── Products, Categories, Rates, Users, Reports, Settings, AuditLogs
│   ├── Customers, CustomerLedger, CustomerDailySummary, CustomerCreditAggregate, BulkEntry
│   └── SalesCredit, SalesDailySummary, SalesCreditReport          # salesperson credit
│
├── components/             # Reusable UI components
│   ├── Layout, ErrorBoundary, PageHeader, Modal, ModalActions, ConfirmationModal, Notification, PageLoader, InlineLoader, BusyOverlay, VersionTag
│   ├── InventoryForm, SortableComponents, ProductPicker, DateRangePicker, Pagination, TablePager, SearchBox
│   ├── CustomerLedgerPanel, LedgerFilters, BulkItemsSheet, ResetBalancesModal
│   ├── CustomerCreditReport, CustomerStatementReport
│   ├── MfaSettings, MfaManualKey
│   └── aggregated/ audit/ breakdown/ bulk/ catalog/ creditReport/ customers/ daily/ dailySummary/
│       layout/ ledger/ login/ reports/ settings/ stock/ users/     # the parts of one screen each
│
├── hooks/                  # useStockSheet, useLayoutEditor, useSheetLocks, useCustomerReorder, useReport
│
└── utils/                  # dateUtils (ALWAYS), sheetFormat, constants, balance, ledgerFilters, creditLock,
                            # fetchAllPages, appVersion, device, errorReporting, useLatestRequest,
                            # apiError, formStyles, paginateGroups, auditLabels,
                            # stockMath, ledgerEntry, bulkEntry, breakdownMath, reportGroups, creditReportMath
```

---

## 3. Route Tree (`src/App.jsx`)

```
/login                         — Public, Login page (no layout wrapper)
/                              — ProtectedRoute → Layout (sidebar + Outlet)
  index                        → Dashboard
  /inventory                   → DailyInventory      (salesperson + admin)
  /aggregated                  → AdminRoute → AggregatedInventory
  /breakdown                   → AdminRoute → SalespersonBreakdown
  /products                    → AdminRoute → Products
  /categories                  → AdminRoute → Categories
  /rates                       → AdminRoute → Rates
  /customers                   → AdminRoute → Customers
  /customers/daily-summary     → AdminRoute → CustomerDailySummary
  /customers/daily-summary/salespersons → AdminRoute → CustomerCreditAggregate
  /customers/:id               → AdminRoute → CustomerLedger
  /sales-credit/daily-summary  → SalespersonRoute → SalesDailySummary
  /audit-logs                  → SuperAdminRoute → AuditLogs
  /users                       → AdminRoute → Users
  /reports                     → AdminRoute → Reports
  /sales-credit                → SalespersonRoute → SalesCredit  (salespersons only)
  /sales-credit/bulk           → SalespersonRoute → BulkEntry salesperson
  /customers/bulk              → AdminRoute → BulkEntry
  /sales-credit/report         → SalespersonRoute → SalesCreditReport  (salespersons only)
  /settings                    → ProtectedRoute → Settings  (any logged-in user)
```

### Route Guards

**`ProtectedRoute`** — any authenticated user
- `loading = true` → renders `<PageLoader />`
- `user = null` → redirects to `/login`
- Otherwise → renders `{children}`

**`SalespersonRoute`** — salespersons only (`user.role === 'salesperson'`, else redirect to `/`)

**`SuperAdminRoute`** — admin with `isSuperAdmin`, else redirect to `/`

**`AdminRoute`** — admin users only
- `loading = true` → renders `<PageLoader />`
- `user = null || user.role !== 'admin'` → redirects to `/`
- Otherwise → renders `{children}`

**Rule:** Never add inline auth checks (`if (!user) return ...`) inside page components. All access control lives in route guards in `App.jsx`.

---

## 4. Authentication System

### 4.1 AuthContext (`src/context/AuthContext.jsx`)

Single source of truth for auth state. Access via the `useAuth()` hook.

```js
const { user, login, logout, loading } = useAuth();
```

| Property | Type | Description |
|----------|------|-------------|
| `user` | `object \| null` | `{ id, username, mobile, role, isSuperAdmin, shift }` (camelCase `isSuperAdmin`; `shift` is an object or `null`) |
| `loading` | `boolean` | `true` while restoring session from localStorage on mount |
| `login(username, password)` | `async fn` | Authenticates, stores token + user in localStorage, sets `user` state |
| `verifyMfa(mfaToken, code)` / `setupRequiredMfa(mfaToken)` / `confirmRequiredMfa(mfaToken, code)` / `finishSetup(session)` | `async fn` | MFA login steps (see Login.jsx); `login()` may resolve `{ success: false, mfaVerifyRequired | mfaSetupRequired, mfaToken }` |
| `logout()` | `async fn` | Clears localStorage and sets `user = null` **first**, then calls `POST /api/auth/logout` with the old token (callers navigate away at once; a reload before the reply must not restore the session) |

**Session Restore on Reload:**
1. Read `token` from localStorage
2. Decode JWT payload via `atob(token.split('.')[1])`
3. If `payload.exp * 1000 < Date.now()` → expired, clear localStorage, stay logged out
4. If valid → set `user` from localStorage without a network round-trip

**Never access localStorage for auth data directly in components.** Always use `useAuth()`.

### 4.2 Axios Instance (`src/api/axios.js`)

```js
import api from '../api/axios';  // always this import — never create new instances
```

| Config | Value | Reason |
|--------|-------|--------|
| `baseURL` | `VITE_API_URL` | Configurable per environment |
| `timeout` | 90,000 ms | Handles Render cold-start delays |
| `withCredentials` | `true` | Sends httpOnly cookie cross-origin |

**Request interceptor:** Reads `localStorage.getItem('token')` and sets `Authorization: Bearer <token>`.

**Response interceptor:**
- HTTP `401` → clears localStorage, redirects to `/login` — except a 401 from `/api/auth/login` or `/api/auth/mfa/*` (a wrong password or code), which stays on the form so its message is shown
- HTTP `403` with message `"No token provided!"` → same (session expired)
- HTTP `403` with message `"Require Admin Role!"` → **does NOT redirect** (valid user hitting admin route)

### 4.3 Login Response Shape
```js
{
    accessToken: "eyJ...",    // stored as localStorage.getItem('token')
    id: 5,
    username: "salesperson1",
    mobile: "9999999999",
    role: "salesperson",       // "admin" | "salesperson"
    isSuperAdmin: false,
    shift: { id: 2, name: "Midday", login_time: "12:00", display_order: 2, is_last_shift: false } // or null
}
```

`accessToken` is stored separately from the `user` object in localStorage.

---

## 5. Date Utilities (`src/utils/dateUtils.js`)

**Mandatory rule:** Never use `new Date()` or `Date.now()` directly for date defaults or display. This app is India-specific; machine timezone may differ.

```js
import { getIndiaDate, getYesterday, formatDateDisplay } from '../utils/dateUtils';

getIndiaDate()               // → "2026-04-03"  (Asia/Kolkata timezone)
getYesterday()               // → "2026-04-02"
getIndiaMinutesOfDay()       // → 615 at 10:15 India time
formatDateDisplay('2026-04-03')  // → "Friday, April 3, 2026"
```

**When to use each:**
- "What time of day is it" (auto-picking a shift) → `getIndiaMinutesOfDay()`
- Default selected date in DailyInventory → `getIndiaDate()`
- Default date range start in Reports → `getYesterday()` to yesterday
- Human-readable date in table headers → `formatDateDisplay(dateString)`

---

**Sheet formatting** (`src/utils/sheetFormat.js`): the stock form and the sales reports share `formatQty` (2 decimals or —), `formatAmount` (₹, from a number or numeric string), `formatShiftTime` ("5AM") and `formatFinalizedAt(ts, { withYear })`. Do not redefine these in a page.

---

## 6. Component Patterns

**Where code goes:** a page in `pages/` holds the state, the requests and the handlers; its table, dialogs and toolbars are components in a folder under `components/` named after the screen. Sums and payload building are plain functions in `utils/`; state shared by several effects is a hook in `hooks/`. ESLint warns past 150 lines per function, 400 per file or complexity 20 — split instead of adding to a file that already warns.

**Shared pieces, do not rewrite them:** `BusyOverlay` (saving), `errorMessage(err, fallback)` from `utils/apiError.js`, `FIELD_CLASS` from `utils/formStyles.js` (dialog fields), `TablePager` with `paginateGroups()`, `SearchBox`.

### 6.1 Page-Level Loading & Error Pattern

Every page component that fetches data MUST implement this pattern:

```jsx
const [data, setData] = useState([]);
const [loading, setLoading] = useState(true);
const [error, setError] = useState(null);
const [notification, setNotification] = useState(null);

useEffect(() => {
    const fetchData = async () => {
        try {
            setLoading(true);
            setError(null);
            const res = await api.get('/api/resource');
            setData(res.data);
        } catch (err) {
            setError(err.response?.data?.message || 'Failed to load data');
        } finally {
            setLoading(false);
        }
    };
    fetchData();
}, [dependency]);

// In JSX:
if (loading) return <PageLoader />;
if (error) return (
    <div className="p-6">
        <div className="text-red-600 bg-red-50 border border-red-200 rounded-md p-4">{error}</div>
    </div>
);
```

**Refetch on a filter or date change:** answers can arrive out of order, so only the newest request may update the screen. Use an `AbortController`, or `const startRequest = useLatestRequest()` (`utils/useLatestRequest.js`) and skip every state update once `isLatest()` is false.

### 6.2 Form Submission Pattern

```jsx
const [submitting, setSubmitting] = useState(false);

const handleSubmit = async (e) => {
    e.preventDefault();
    try {
        setSubmitting(true);
        await api.post('/api/resource', formData);
        setNotification({ message: 'Saved successfully', type: 'success' });
        // reset form or navigate
    } catch (err) {
        setNotification({
            message: err.response?.data?.message || 'Save failed. Please try again.',
            type: 'error'
        });
    } finally {
        setSubmitting(false);
    }
};
```

Disable submit button while `submitting = true` to prevent double-submission.

### 6.3 Destructive Action Pattern

Always require confirmation before delete, lock, or password reset:

```jsx
const [confirmation, setConfirmation] = useState({ isOpen: false, title: '', message: '', action: () => { }, isDanger: false });

<ConfirmationModal
    isOpen={confirmation.isOpen}
    onClose={() => setConfirmation({ ...confirmation, isOpen: false })}
    onConfirm={confirmation.action}
    title={confirmation.title}
    message={confirmation.message}
    isDanger={confirmation.isDanger}
    confirmText="Delete"
/>
```

### 6.4 Notification Pattern

```jsx
const [notification, setNotification] = useState(null);

// Show:
setNotification({ message: 'Product updated successfully', type: 'success' });
// Types: 'success' | 'error' | 'warning' | 'info'

// Render (always in JSX):
{notification && (
    <Notification
        message={notification.message}
        type={notification.type}
        onClose={() => setNotification(null)}
    />
)}
```

### 6.5 Role-Based Rendering

```jsx
const { user } = useAuth();

// Show admin-only UI elements:
{user?.role === 'admin' && (
    <button onClick={handleLock}>Lock Shift</button>
)}

// Super-admin-only:
{user?.role === 'admin' && user?.isSuperAdmin && (
    <button onClick={handleBackdate}>Set Historical Rate</button>
)}
```

---

## 7. Page Components Reference

### `Login.jsx` — `/login`
- Public route (no auth required)
- Calls `useAuth().login(username, password)` on submit
- Handles Render cold-start: shows "Server is waking up..." message if request takes >5s
- Redirects to `/` on success
- **MFA:** if `login()` resolves `{ mfaVerifyRequired, mfaToken }` the page switches to a code step (`useAuth().verifyMfa(mfaToken, code)`; TOTP or backup code; "Back to sign in" resets). If it resolves `{ mfaSetupRequired, mfaToken }` the page calls `setupRequiredMfa`, shows the QR **plus the typed setup key with a Copy button** (`components/MfaManualKey.jsx`, parsed from the `otpauth` link; also under the QR in Settings → Security — for a phone that cannot scan its own screen) and a 6-digit box, then `confirmRequiredMfa`; the one-time backup codes are shown and the session is only started (`finishSetup`) once the user clicks "I've saved my codes". The axios interceptor does not redirect on 401s from `/api/auth/mfa/*`, so wrong-code errors stay on the form
- Do NOT add any auth checks here — already handled by `ProtectedRoute` in App.jsx

### `Dashboard.jsx` — `/`
- Entry point after login
- Accessible to all authenticated users
- Shows overview/summary stats

### `DailyInventory.jsx` — `/inventory`
- Admin's Shift Submission Status cards have **two independent lock buttons per shift**: *Stock entries* and *Customer credit* (`?scope=stock|credit` on the shift-lock endpoints), each with its own confirmation
- Core data entry page for salespersons and admins
- Uses `getIndiaDate()` as default selected date
- Date picker: today and past only — no future dates
- Polls shift lock status every 60 seconds (`setInterval` in `useEffect`)
- **Salespersons:** See only their own shift's inventory
- **Admins:** Can view any shift/user data
- Renders `<InventoryForm />` for data entry. `InventoryForm` loads products, rates and stock per date; **only the newest load may fill the form** (the page opens on today, then the chosen date — a slower answer for today must not overwrite that date's prices)
- Disables form when shift is locked. Salesperson banners: "stock entries are locked" once finalized; "Customer credit is locked" when stock is open again but `credit_locked` is still set

### `AggregatedInventory.jsx` — `/aggregated`
- Admin only
- Calls `GET /api/inventory/daily/:date/aggregate`
- Shows all shifts side-by-side per product
- Includes per-shift lock/unlock controls

### `SalespersonBreakdown.jsx` — `/breakdown`
- Admin only
- Calls `GET /api/users` and `GET /api/inventory/daily/:date/aggregate?userId=`
- Filterable by salesperson; preselects the active salesperson of the shift on now (India time: 5:00–10:00 first shift, 10:01–15:00 second, otherwise the last shift)
- Hides 3PM and route-return columns for Evening shift rows

### `Products.jsx` — `/products`
- Admin only — full CRUD
- No reordering here: product and category order is set in Settings → Daily Sales Counter Layout (`InventoryForm` with `enableDragDrop`)
- Create/edit via inline modals
- Calls: `GET /api/products`, `POST`, `PUT /:id`, `DELETE /:id`

### `Categories.jsx` — `/categories`
- Admin only — full CRUD
- Archiving a category cascades to its products (server enforces). The confirmation says so
- Calls: `GET /api/categories`, `POST`, `PUT /:id`, `DELETE /:id`

### `Rates.jsx` — `/rates`
- Admin only
- Shows `purchase_price` only to admins (server hides it for others — do not try to show it)
- Shows today's rate per product; a scheduled one (`is_scheduled`) is listed too with a "Scheduled" badge and keeps its own date when edited
- Calls: `GET /api/rates`, `POST`, `PUT /:id`, `DELETE /:id`

### `Users.jsx` — `/users`
- Admin only
- A regular admin sees admin accounts but no actions on them ("Super admin only"); the server refuses with 403
- Cannot delete `is_super_admin = true` users (show informative error if attempted)
- Reset password action requires `<ConfirmationModal />`
- Role dropdown offers Super Admin to super admins (sent as `role: 'super_admin'`; rows show a "Super Admin" badge; the Active Account box is disabled for an active super admin until Admin is chosen; editing a super admin offers only **Admin** (demote — an amber "will lose super admin rights" warning shows) or **Super Admin**, never Salesperson; the server's refusals for yourself / the root super admin are shown as the error). MFA column (On / Required / Off for admins); super admins also get a shield button per admin to require / stop requiring MFA (`PUT /:id/mfa-required`, confirmation modal)
- Calls: `GET /api/users`, `PUT /:id`, `POST /:id/reset-password`, `DELETE /:id`, `PUT /:id/mfa-required`

### `Reports.jsx` — `/reports`
- Admin only
- Four views (tabs): **Counter Sales Report**, **Salesperson Report**, **Customer Credit Report** (`components/CustomerCreditReport.jsx`, see §16) and **Customer Statement** (`components/CustomerStatementReport.jsx`)
- Default date range: yesterday to yesterday
- No future date selection; `?date=YYYY-MM-DD` (the Dashboard link) opens the counter report on that day, today included
- Print support via `window.print()`
- Calls: `GET /api/reports/daily/:date`, `GET /api/reports/daily/:from/:to`, `GET /api/reports/salespersons/:from/:to`

### `Settings.jsx` — `/settings`
- All authenticated users
- Salespersons cannot change their own username (server enforces; disable the field in UI)
- Password change requires current password
- **Security** tab (super admins only, `components/MfaSettings.jsx`): enable MFA (QR → 6-digit confirm → backup codes shown once) or disable it with the account password. Calls `GET /api/mfa/status`, `POST /api/mfa/setup|confirm|disable`
- Admin section (app settings) only renders when `user.role === 'admin'`
- Calls: `GET/PUT /api/settings/profile`, `POST /api/settings/change-password`, `GET/PUT /api/settings/app`

---

## 8. Components Reference

### `Layout.jsx`
App shell. Wraps all authenticated routes via `<Outlet />`.

**Sidebar navigation items by role:**
| Link | Admin | Salesperson |
|------|:---:|:---:|
| Dashboard | ✓ | ✓ |
| Daily Sales Counter | ✓ | ✓ |
| Aggregated Sales | ✓ | — |
| Aggregated Credit | ✓ (`/customers/daily-summary/salespersons`) | — |
| Sales Breakdown | ✓ | — |
| Products | ✓ | — |
| Categories | ✓ | — |
| Rate Sheet | ✓ | — |
| Users | ✓ | — |
| Reports | ✓ | — |
| Customer Credit | ✓ (`/customers`) | ✓ (`/sales-credit`) |
| My Credit Report | — | ✓ (`/sales-credit/report`) |
| Settings | ✓ | ✓ |
| Audit Logs | super admin only | — |

Responsive: hamburger menu on mobile, expanded sidebar on desktop.

### `InventoryForm.jsx`
Core stock entry form, used by `DailyInventory.jsx` and, as the layout editor, by `Settings.jsx` (`enableDragDrop`, `showLayoutSaveButton`, `hideSaveButton`, `readOnly`).

**Shift-aware columns** (every shift has opening stock, one "stock received" input and one "stock remaining" input, sent as `stock_received` and `night_stock`):
- Midday (`has_route_return`) adds `stock_3pm_received` and `route_return`
- The last shift labels the columns "5PM Stock Received" and "Night Stock"

**Behaviour:**
- Reports unsaved changes through `onDirtyChange`; `DailyInventory` does the `beforeunload` warning
- **Save** and **Finalize & Submit** both call `POST /api/inventory/daily` (`finalize` false / true), each after a confirmation
- Inputs are disabled when the day is locked (`lockStatus.is_locked`), the shift is finalized (`shiftLocked`) or `readOnly`
- Layout save calls `PATCH /api/categories/reorder` and `PATCH /api/products/reorder`

### `Notification.jsx`
Toast notification. Always auto-dismisses after a timeout.

Props: `message` (string), `type` ('success' | 'error' | 'warning' | 'info'), `onClose` (callback)

Color mapping:
- `success` → green-100 bg, green-600 text, green border
- `error` → red-100 bg, red-600 text, red border
- `warning` → yellow-100 bg, yellow-600 text, yellow border
- `info` → blue-100 bg, blue-600 text, blue border

### `PageHeader.jsx`
The heading card of every page (title, optional `subtitle`, page actions as children), left-aligned with actions on the right. Use it for any new page; do not hand-build a header.

### `Modal.jsx` / `ModalActions.jsx`
Every dialog uses `Modal` (`title`, `subtitle?`, `onClose`, `busy?`: blocks the X and Escape) with `ModalActions` as its footer (`onCancel`, `onSubmit?` — without it the button submits the form, `submitLabel`, `disabled`, `cancelDisabled`, `danger`). Blue is the action button; red only for destructive actions. Result popups are `Notification`. The one exception is `BulkItemsSheet`, a full-height panel.

### `ConfirmationModal.jsx`
Confirm/cancel dialog, built on `Modal`.

Props: `isOpen`, `title`, `message`, `onConfirm`, `onClose`, `confirmText?` (default "Confirm"), `cancelText?` (default "Cancel"), `isDanger?`

It renders nothing while `isOpen` is false.

### `SortableComponents.jsx`
`SortableCategoryHeader` and `SortableProductRow`, the draggable table rows of `InventoryForm` (`@dnd-kit`).
- Dragging is on only with `enableDragDrop`
- Do not add other drag-and-drop libraries

### `ErrorBoundary.jsx`
React error boundary wrapping the full app.
- Catches uncaught render errors
- Shows a fallback UI instead of blank screen
- Reports the crash with `sendCrashReport()` (`utils/errorReporting.js`)
- Do not remove — prevents white-screen-of-death in production

Errors outside rendering (clicks, timers, promises) are reported by `startErrorReporting()`, called once in `main.jsx`. Failed API calls are skipped: the server already alerts them.

### `PageLoader.jsx`
Full-page centered spinner. Use for:
- `AuthContext.loading = true` (initial session restore)
- Page-level data fetch in progress
- Route transitions

---

## 9. Styling Conventions (Tailwind CSS)

### Color Palette
| Use Case | Tailwind Classes |
|----------|-----------------|
| Primary actions (buttons, links) | `bg-blue-600 hover:bg-blue-700 text-white` |
| Success states | `text-green-600 bg-green-50 border-green-200` |
| Error states | `text-red-600 bg-red-50 border-red-200` |
| Warning states | `text-yellow-600 bg-yellow-50 border-yellow-200` |
| Info states | `text-blue-600 bg-blue-50 border-blue-200` |
| Page background | `bg-gray-50` |
| Card background | `bg-white` |
| Body text | `text-gray-700` |
| Muted text | `text-gray-500` |
| Borders | `border-gray-200` |

### Component Base Classes
| Component | Base Classes |
|-----------|-------------|
| Primary button | `px-4 py-2 rounded-md font-medium text-sm bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50` |
| Secondary button | `px-4 py-2 rounded-md font-medium text-sm border border-gray-300 text-gray-700 hover:bg-gray-50` |
| Danger button | `px-4 py-2 rounded-md font-medium text-sm bg-red-600 text-white hover:bg-red-700` |
| Text input | `border border-gray-300 rounded-md px-3 py-2 text-sm focus:ring-blue-500 focus:border-blue-500 w-full` |
| Card | `bg-white rounded-lg shadow p-6` |
| Table wrapper | `overflow-hidden shadow ring-1 ring-black ring-opacity-5 rounded-lg` |
| Table | `min-w-full divide-y divide-gray-200` |
| Table body | `bg-white divide-y divide-gray-200` |
| Table header cell | padding only, e.g. `px-6 py-3` — look and centring come from `index.css` |
| Table data cell | `px-6 py-4 whitespace-nowrap text-sm text-gray-900` |

**One table style:** `src/index.css` centres every `th` / `td` and gives every `thead th` the same look (blue-50 background, blue-800 bold uppercase `text-xs`). Do not add `text-left` / `text-right` to cells; flex content inside a cell is centred too. The only left-aligned cells are category label rows (`td.group-label`). Printed report tables (inline styles in `Reports.jsx`) follow the same centring.

### Responsive Design
- **Mobile-first.** Default styles are for small screens.
- Expand layouts at `md:` (768px+) and `lg:` (1024px+).
- Sidebar is hidden on mobile, shown on `md:` and above.
- Tables use horizontal scroll on mobile: wrap in `<div className="overflow-x-auto">`.
- **Full-screen overlays (modals, "Saving…", "Success!" popups) are `fixed inset-0` — keep using exactly that.** `src/index.css` has an unlayered `@supports (height: 100lvh) { .fixed.inset-0 { height: 100lvh; padding-bottom: max(1rem, calc(100lvh - 100dvh)); … } }` rule because on iPhone Safari `bottom: 0` stops above the browser's bottom toolbar, which left a strip of page under the popup that was neither dimmed nor blurred. Do not remove it, do not give an overlay its own `h-*`/`bottom-*`, and do not build a popup from some other positioning. `src/index.css.test.js` guards the rule. (If a device ever still shows the strip, the next step is `viewport-fit=cover` in `index.html`, which also needs `env(safe-area-inset-*)` padding on the app shell.)

---

## 10. State Management Rules

This app uses **local component state only** (no Redux, no Zustand, no MobX).

| State Type | Where It Lives |
|-----------|---------------|
| Authentication | `AuthContext` (global, context) |
| Page data (products list, inventory rows) | Local `useState` in page component |
| UI state (modals, notifications, form values) | Local `useState` in the component using it |
| Cross-page shared data | Re-fetch on mount — do not try to share via prop drilling |

**Rules:**
- Do not lift state up beyond what is strictly necessary
- Do not create new contexts — `AuthContext` is the only one
- Do not cache API responses in state across page navigations — always re-fetch on mount

---

## 11. Performance Rules

- Use `useCallback` for event handlers passed as props to memoized children
- Use `useMemo` only when computing expensive derived data from large arrays
- Do not prematurely memoize — profile first
- Images: none currently; if added, use `loading="lazy"` on `<img>` tags
- Avoid `useEffect` chains (effect triggers state → triggers another effect) — compute derived state inline instead
- The shift lock polling interval (60 seconds in `DailyInventory.jsx`) must always be cleared in the cleanup function: `return () => clearInterval(intervalId)`

---

## 12. Accessibility Rules

- All `<button>` elements must have a visible label or `aria-label`
- All form inputs must have an associated `<label>` (use `htmlFor` + `id`)
- Modal dialogs must trap focus and support `Escape` to close
- Color alone must not convey meaning — pair colors with icons or text labels
- Use semantic HTML (`<table>`, `<th>`, `<nav>`, `<main>`, `<header>`)

---

## 13. What NOT to Do (Frontend)

| Do NOT | Reason |
|--------|--------|
| `new Date()` for date defaults | Machine timezone ≠ India; use `dateUtils.js` |
| `import axios from 'axios'` | Bypasses JWT interceptors; use `src/api/axios.js` |
| Create new React contexts | `AuthContext` is the only context; avoid global state proliferation |
| Access `localStorage` for auth data directly in components | Use `useAuth()` |
| Show `purchase_price` for non-admin users | Server-side data access control; do not try to display it |
| Add `try/catch` to every API call without user-facing feedback | Silent failures confuse users |
| Use inline styles | Use Tailwind classes |
| Hardcode `shift_id` values | IDs are DB-seeded and differ between environments |
| Disable the `ErrorBoundary` | Prevents white-screen crashes in production |
| Reduce the 90-second Axios timeout | Render cold starts need this tolerance |
| Navigate programmatically after `window.location.href = '/login'` | Axios interceptor already handles forced logout |
| Show stack traces to users | Security risk; show `err.response?.data?.message` only |

---

## 15. Testing (Vitest + React Testing Library)

**Run:** `npm test` · `npm run test:coverage` (same + v8 coverage gate; this is what CI runs on every PR)

Thresholds live in `vite.config.js` (`statements 88 / branches 83 / functions 83 / lines 89`, ~4 points under the measured baseline of 92.7 / 87.5 / 88.4 / 93.7). They were 92 / 82 / 86 / 93 until the happy-path page tests moved to the live UI suite (`automation-ui/`, map in `automation-ui/COVERAGE.md`). Raise them when coverage rises; never lower them to get a PR through.

**Two layers.** Vitest (here) proves component logic against a mocked API. The live suite in `automation-ui/` proves user journeys against the deployed frontend, API and database (create / edit / delete, role navigation, totals from real data). **A mocked test earns its place only if it gives something a live run cannot**: failure / loading / empty states, races ("only the newest request updates the screen"), timers and debounce, MFA, browser quirks, drag-and-drop internals, pure units. A new user-facing flow gets a journey there as well as its Vitest file here.

| Layer | Where | What is asserted |
|-------|-------|------------------|
| Utilities | `src/utils/*.test.js` | India-timezone dates (time frozen), money formatting |
| API / auth | `src/api/axios.test.js`, `src/context/AuthContext.test.jsx` | 90 s timeout contract, bearer token, forced logout only on 401 / "No token provided!", session restore / expiry |
| Components | `src/components/*.test.jsx` | Layout navigation per role, Notification sanitising, InventoryForm calculations / save / finalize / layout editor, dnd-kit rows |
| Pages | `src/pages/*.test.jsx` | Every page: loading, error, empty states, races, payload details and edge cases a live run cannot reach (happy-path flows live in `automation-ui/`) |
| Routing | `src/App.test.jsx` | `ProtectedRoute` / `AdminRoute` / `SuperAdminRoute` for logged-out, salesperson, admin, super admin |

**Conventions**
- Mock the shared API module (`vi.mock('../api/axios', ...)` with `mockApi()` from `src/test/helpers.jsx`) — never the network. Never import `axios` directly in a test or component.
- Mock `useAuth` per file for role-dependent pages; use the real `AuthProvider` only in `AuthContext.test.jsx` and `App.test.jsx`.
- Freeze time with `vi.useFakeTimers({ toFake: ['Date'] })` so promises and RTL polling still work.
- Many forms render `<label>` without `htmlFor`, so `getByLabelText` cannot find them: use `fieldByLabel(form, 'Name')` from the helpers (and prefer fixing the label when you touch a form — see §12).
- The Reports page renders a print-only copy of each table; scope assertions to the on-screen table (`.no-print`).
- Assert numbers worked out by hand in the test (e.g. 25 × ₹50 = ₹1,250), not values read back from the component.
- A new page or component ships with its test file in the same commit.

---

*Keep this document current. If you add a page, change auth flow, add a utility, or change a UI pattern, update this file in the same commit.*

---

## 16. Customer Ledger & Product Picker

- **`components/ProductPicker.jsx`** — shared optional products of a credit, picked **by brand** (the product's category; none = "Other"): a search box across all brands (**Search product to add**; Enter never submits), **one sideways-swiping row** of brand buttons with a count of what is added (hidden when there is one group), a scrolling list of that brand's products with **+**, then − / quantity / + / × (− below 1 removes), and **Added (N)**, which swaps the list for what was chosen. A new product starts at quantity 1; one added from a search is then shown under its brand with the quantity selected; at most 50 per entry. Props `products` (`[{id,name,unit,category?}]`), `value` (`[{ id, quantity }]`, typed text, `''` = none), `onChange(items)`, optional `label`, `fill` (take the parent's height). Used by the Add/Edit Credit forms and `BulkItemsSheet`. **The amount is always typed by hand** — never calculate it from products.
- Products come from `GET /api/products` (active only — those enabled in the daily counter). The request must tolerate a non-array response (`Array.isArray` guard); test mocks must route `api.get` by URL.
- Payload field is `products` (`[{ product_id, quantity? }]`; a blank quantity is left out — it is optional); it is **omitted when empty** on create (an edit sends `[]` to clear), and never sent for a payment. History chips read "Milk × 4 Packets" when a quantity was saved.
- **Advance (excess amount) & balance colours** (`utils/balance.js`: `balanceKind`, `balanceTextClass`, `balanceAvatarClass`, `formatBalance`): a customer's balance is **positive = owes (red)**, **0 = settled (green)**, **negative = holds an advance (purple)**. An advance is written **"Adv ₹5,758.50"** (positive amount, never a minus sign) and, in a ledger header, as **"Advance held"** instead of "Balance owed" — the colour is always paired with a word. Used by the customer list rows/avatars, the ledger header and its Balance column, and the Daily Summary "Owes till" cell. **Total outstanding** (header, Daily Summary card) comes from the server and counts only what is owed; the advance is shown beside it as a purple **"Advance held ₹X"** line, only when above 0. The list has an **Advance** filter chip (`status=advance`) and the footer reads "N customers · M pending · K advance".
- **Collecting an excess amount** (Record Payment, and Edit Payment) — **automatic, there is no option for the user**: **Record Payment is always available** (also at ₹0 owed or when an advance is held) and the amount box has **no `max`**. The form's first line reads "Currently owed: ₹X", "Advance held: ₹X" or "Nothing is owed. Anything collected is kept as an advance.". What is owed (never below 0; while editing, owed + the payment's own amount) is the most that is *not* excess. Typing more simply **turns the extra into an advance**: a purple notice (plain text, no checkbox, Save stays enabled, Enter works) says "₹300.00 is more than the ₹700.00 owed. The extra ₹300.00 will be saved as advance." (or "Nothing is owed. The whole ₹300.00 will be saved as advance."), and the request carries `allow_excess: true` (create and edit) — the flag is the API's explicit opt-in, which the form always sends when there is excess; it is never sent for an amount within what is owed. Editing a payment **without changing its amount** shows no notice and sends no `allow_excess`. The 50% / 75% / Full buttons are unchanged and only appear while something is owed. The server can still refuse (e.g. a backdated date that overdraws an earlier day) — its message is shown in the form. Do not add a confirmation checkbox/step back: the decision was to make it automatic.
- **Record Payment** has no product field (the server rejects one). It has a green **"Full amount ₹X"** button under the amount that fills in everything owed in one tap (while editing a payment, the most it can be: owed + the payment's own amount). **50%** and **75%** buttons beside it fill that share of the same amount (rounded to 2 decimals, e.g. 75% of ₹1,234.50 = 925.88). All three are shown for payments only and only when that amount is above 0.
- **Note** is a multi-line `<textarea>` (5 rows, `maxLength` 2000, matching the server schema).
- The history table has separate **Products** (chips stacked vertically, one per line, from `entry.products`), **Note** (plain text) and **Added By** (`created_by_name`) columns — products are blue chips, the person is a purple chip — never mix products into the note text.
- `Layout.jsx`'s content wrapper has `min-w-0` so wide tables scroll inside their own card instead of stretching the whole page on phones. Keep it.
- `Layout.jsx`'s desktop sidebar (`lg:`) is a full-height flex child (not `fixed`) holding a `sticky top-0 h-screen` panel — so the blue background runs the whole page height (no white strip on the left of long pages / tablets) while the menu stays in view. Do not go back to `fixed h-screen` + `lg:ml-64`.
- **Loading state:** every Customer Credit page (list, ledger, Daily Summary) shows `components/InlineLoader.jsx` — the bouncing 🥛 spinner the Dashboard/Reports use — inside the table (`<tr><td colSpan><InlineLoader message=… /></td></tr>`) — or inside the split-view list (`<li><InlineLoader … /></li>`) — never plain "Loading…" text. It renders `role="status"`, which the tests assert.
- **Pagination:** the **customer lists have no pages** (see the split view below: one scrolling list); **the customer ledger has none either** — it is one scrolling table (`aria-label="Ledger entries"`, `overflow-auto max-h-[70vh]`, sticky column headings). Both read every page behind the scenes through `utils/fetchAllPages.js` (`fetchAllPages(fetchPage, pick)` → `{ first, rows }`; `limit=100`, `page=1..totalPages`; page 1's response carries totals / balance / filter options) and only the newest request may update the screen. `components/Pagination.jsx` is still used by the Daily Summary and the Customer Credit Report. Customer search is **server-side** and debounced (300 ms). After adding, editing or deleting a ledger entry the whole ledger is reloaded. The ledger arrives **newest first** — never `reverse()` it on the client.
- **Customer Credit split view** (`pages/Customers.jsx`, `/customers`): the screen is a **list on the left and the open customer on the right**, so the salesperson never has to leave the page to take a payment.
  - **Reset Balances** (super admin only, `user.isSuperAdmin`): `components/ResetBalancesModal.jsx` — pick one active customer or "All customers" (which also clears deleted customers' entries; they are not listed by name), type `RESET` (the keyboard opens in capitals), then `POST /api/customers/reset`; the list and open ledger reload. The names load inside the dialog with page progress; "All customers" can be chosen meanwhile, and a failed load shows there with **Try again**. While the reset runs the button shows a spinner and "Deleting…", Cancel is disabled, and a failure is shown inside the dialog.
  - **Left (`<aside aria-label="Customers">`)**: search (server-side, debounced), **All / Pending / Cleared / Advance / Today's Credit / Today's Recovery** chips (single-select, `aria-pressed`; the first four are sent as `status=pending|cleared|advance`, omitted for All; the last two as `activity=credit_today|recovery_today` and make each row show "Credit today ₹X" / "Paid today ₹X" from `today_amount`; changing it returns to page 1; combines with search and the deleted toggle), "Show deleted customers", one **button row per customer** (initials avatar — `aria-hidden` so it stays out of the accessible name — name, mobile, balance red when owed / green when settled; the open one has `aria-current`) and a footer "N customers · M pending · K advance" (`pagination.total`, `pending_count`, `advance_count`). The list is **one scrolling list** (`<ul aria-label="Customer list">`, `overflow-y-auto`, `min-h-[18rem] max-h-[70vh]`) — **no pager**. It reads every matching customer behind the scenes (`GET /api/customers` with `limit=100`, `page=1..totalPages`, totals from page 1) and only the newest request may update the screen; a failing page shows the server message. Search, the chips and "Show deleted" simply reload the whole matching list. This is why reordering can reach every customer.
  - **One layout at every screen size** (phone, tablet, desktop): the list and the ledger are always **side by side** (`flex-row`, never stacked, nothing hidden or swapped when a customer is opened — no "back to list" button). The list column is `w-[44%]` on phones (compact rows: no avatar, balance under the name, chips wrap, smaller page header), `sm:w-72` from 640 px and `xl:w-96` from 1280 px; the ledger takes the rest and its table scrolls inside its own card. Do not reintroduce a phone/tablet list-or-detail switch.
  - **Collapse / expand (all sizes)**: the dark slate **Hide** button (chevrons-left icon + text) in the search row collapses the list to a dark slate rail (`w-12 sm:w-14`, tall, vertical "Customers" label + chevrons-right) that is the **Expand customer list** button; the list card stays mounted with `hidden`. **The list is never collapsed automatically — it stays open until the user collapses it** (a requirement; do not add auto-collapse). The ledger table uses tighter padding, `text-xs` and wrapping Type / Note / Added By below `xl` so it needs less width when the user has collapsed the list on an iPad (fits at 820 px portrait and 1180 px landscape with the list collapsed). The ledger keeps working while collapsed, and on a phone this is how to give the ledger the full width.
  - **Right (`<section aria-label="Customer ledger">`)**: nothing is auto-selected (it shows "Select a customer" so a payment cannot land on the wrong person). Opening a customer renders `CustomerLedgerPanel` (`key` = id + `ledgerVersion`) under a strip with a purple **Created by {name}** chip (`created_by_name`, hidden when unknown) and **Delete customer** / **Restore customer** (confirmation as before). The open customer is kept even if a search or filter hides them from the list; the list row's fresher balance wins over the copy captured at click time.
  - After any ledger add / edit / delete the panel calls `onChanged`, which reloads the list so balances stay current; delete / restore bumps `ledgerVersion` to reload the ledger.
  - **Reorder (a deliberate, confirmed mode — no accidental drags):** the list has a full-width solid indigo **Reorder customers** button (disabled with fewer than 2 customers). Pressing it opens a confirmation ("Reorder customers" → **Start reordering** / Cancel). Confirming **loads the WHOLE active list** (`GET /api/customers?include_inactive=false&limit=100`, paged until `totalPages`; search and filters are ignored, so the arranged list is always the complete one) behind the "Processing…" overlay — so a customer on page 2 or 10 can be moved to any place; if loading fails the server message shows and reorder mode is not entered. In the mode the same scrolling list shows all customers (footer and banner show the full count "Reordering all N customers") and every row has a grip handle (`aria-label="Reorder <name>"`, `@dnd-kit` sortable, pointer + keyboard) **and move buttons — Move to top / Move up / Move down** (`aria-label="Move <name> to top|up|down"`, disabled at the ends, on the **right of each row** beside "No. N"; while reordering the list column goes full width, the ledger section is `hidden`, the initials avatar is hidden, and the rows are a **plain single-column list** — `divide-y`, `verticalListSortingStrategy`, up to `max-h-[80vh]` — a card grid was tried and collapsed to ~40px rows on iPad Safari, so do not reintroduce one), the reliable way on a phone or across a long list. The toolbar shows **Cancel** and **Save order**. A drag or move **only rearranges the list on screen — nothing is sent**; search, the filter chips, "Show deleted", collapse, pagination, Add Customer, the row buttons and the open ledger are disabled (`inert`/`disabled`). **Cancel** discards the draft (info message, no request; the normal page list is untouched). **Save order** with nothing moved just leaves the mode; otherwise it opens a second confirmation ("Save new order" → **Save order** / Cancel), and confirming sends `PATCH /api/customers/reorder { customerIds }` with **all** active customers in their new order (server keeps deleted customers where they were and writes only rows whose position changed), shows "Customer order saved" and leaves the mode. On failure the server message shows and the **draft stays** (still in reorder mode) so it can be saved again. The confirmation modal's confirm text comes from `confirmation.confirmText` (default "Delete"). Note `Notification` replaces error text containing words like "database" / "connection" with a generic message.
  - The old table, its Ledger link and Created By column are gone from this page; `/customers/:id` (`pages/CustomerLedger.jsx`, a back link around the same panel) stays for deep links such as the Daily Summary ledger icon.
- **Bulk Entry** (`pages/BulkEntry.jsx`, `/customers/bulk` and `/sales-credit/bulk` (`salesperson`); **Bulk Entry** button on both Customer Credit pages): credit or recovery for up to 50 customers in one save (`POST …/entries/bulk`, all or nothing). One type and date per save; switching type with something typed asks before clearing (customers stay). The list starts empty: **Search customer to add** (name or mobile) lists matches only while something is typed (added ones hidden); adding empties the box, closes the list and keeps focus; and rows show in the order added. A row shows balance before → after, a right-aligned amount (Enter moves to the next), ×; credit has **+ Items / N items** opening `components/BulkItemsSheet.jsx` (full-height panel sized to `visualViewport` so the keyboard never covers it; products are picked with `ProductPicker`; note and amount at the bottom) with a one-line dashed summary on the row; recovery has **Full** and no payment-mode choice (every row is sent as `CASH`), and anything above what is owed is shown as advance and sent with `allow_excess`. The total and **Review** bar is `fixed` to the bottom of the screen (not `sticky`, which does not work inside the app frame's scrolling `<main>`). **Review** is disabled while any added customer has no amount, a refused row is unchanged, or (salesperson) the date is locked (`utils/creditLock.js`, shared with `SalesCredit`). A refusal marks the named customer and keeps everything typed; no reply says the save is unconfirmed. Leaving with typed amounts warns (back button and reload/close; the sidebar links do not).
- **`CustomerLedgerPanel`** props: `customerId`, optional `onChanged()`. It owns the balance header, **Record Payment / Add Credit** modals, column filters, history table (one scrolling table, no pager) described below.
- **Column filters:** `components/LedgerFilters.jsx` is a collapsible bar above the ledger table with a control per filterable column — Date (from/to), Type, Product, Added by, Note (contains), Amount (min/max). **Balance has no filter** (it is a running total). Filters run on the **server** (they must cover every entry): the page debounces them (300 ms), sends only the non-blank ones, reloads the whole filtered ledger, and shows "N of M entries match" with a Clear button. Dropdown options come from the response's `filter_options` (only people/products that appear in that ledger, kept even when a filter matches nothing). Helpers live in `utils/ledgerFilters.js` (components must only export components — lint rule).
- **Edit / delete entries (one concept, no reversal):** every live ledger row — payment, credit and opening balance — shows the same pencil (**Edit entry**) and trash (**Delete entry**) icons. Reversed legacy entries, `REVERSAL` rows and deleted customers show no actions. **Edit** reuses the Record Payment / Add Credit modal, prefilled; the title is "Edit Payment" / "Edit Credit" / "Edit Opening Balance". Payments show payment mode (amount `max` = balance owed + the payment's own amount); credits and the opening balance show the **ProductPicker** (including products already on the entry that have since been switched off) and send `product_ids` (`[]` clears); an emptied note is sent as `''`. `PUT /api/customers/:id/entries/:entryId`. **Delete** asks for confirmation — it says the balance owed goes *up* for a payment and *down* for a credit/opening balance, and that it is audited — then `DELETE`. Both reload the whole ledger and show the server's reason when refused (e.g. a later payment would exceed what is owed). The confirm button is always "Delete".
- **Daily Summary page** (`pages/CustomerDailySummary.jsx`, route `/customers/daily-summary`, admin only via `AdminRoute`, opened from the **Daily Summary** button on the customer credit page): a **table** of every customer with credit or payments on one day, in the admin's customer order — Customer (name + mobile), credit given, recovered, **owes till** the end of that day, and a **ledger icon** linking to `/customers/:id` — plus summary cards (credit given, recovered, total outstanding of all customers) and a totals row. **The column headers name the day** — "Credit given today" / "Recovered today" / "Owes till now" for today, "Credit given on 15 Oct 2026" / "Recovered on 15 Oct 2026" / "Owes till 15 Oct 2026" for a past date (the cards use the same wording). The table is **server-paginated** (25 per page, `components/Pagination.jsx`, `noun="customers"`); changing the date or pressing Today returns to page 1, and a page the server clamps is adopted. The totals row and cards cover **all** customers with activity that day, not just the page. **Views:** a tab bar (`aria-pressed` buttons **All activity / Credit given / Recovered**) and the two summary cards (click = open that view, click the open one again = back to All) switch the table; the choice is sent as `view=credit|recovery` (omitted for All), resets to page 1 and is server-side so paging stays right. **Credit given** swaps the Recovered column for **Products** (blue chips, "Milk × 4 Packets") and **Added by** (purple chips); **Recovered** swaps the Credit column for **Mode** (Cash / UPI / Bank) and **Added by**; each has its own empty-state text. The cards keep the whole-day figures in every view. Defaults to today (`getIndiaDate()`), has a date picker (no future dates; clearing it keeps the last date) and a "Today" button. A future date (iPad Safari does not enforce `max`) is turned into today with an info note "Future dates can't be selected. Showing today instead." and is never sent to the server. Data: `GET /api/customers/daily-summary?date=&page=&limit=`. The table is compact on phones (smaller padding/text, icon-only Ledger header) and scrolls inside its own card if needed. The route must stay registered so it is not swallowed by `/customers/:id` (`App.test.jsx` covers it).
- **Aggregated Credit** (`pages/CustomerCreditAggregate.jsx`, route `/customers/daily-summary/salespersons`, `AdminRoute`; its own sidebar item **Aggregated Credit** right below Aggregated Sales, and also opened from the **Aggregated Credit** button on the customer credit page and the "View by salesperson →" link on the admin Daily Summary; data `GET /api/customers/daily-summary/by-salesperson?date=`): one day's customer credit split by who recorded it, like the Aggregated Sales screen. Date picker (default `getIndiaDate()`, no future dates, clearing keeps the date) + Today button. A future date (iPad Safari does not enforce `max`) is turned into today with an info note "Future dates can't be selected. Showing today instead." and is never sent to the server. A blue banner (`aria-label="Totals by salesperson"`) with one tile per column (`data-testid="tile-<key>"`: name, shift or "Entries by admins" / "No shift", "(inactive)" when deactivated, credit given, collected, balance = credit given − collected for that day, customer count), a white **Total for the day** tile (`tile-total`) and total outstanding / advance held. Below: one table (`aria-label="Credit by customer and salesperson"`) with a Credit / Collected column pair per salesperson + Admin, a highlighted **Total** pair, **Owes till** (balance colours from `utils/balance.js`) and a ledger icon to `/customers/:id`; credit cells list the products ("Milk × 4 Packet"), collected cells the payment modes; a footer row repeats each column's Credit / Collected totals (the **Owes till** cell is left blank on purpose — a sum of cumulative balances with advances left out confused admins). Rows come in the admin's customer order (set by Reorder customers). A **search box** above the table (`aria-label="Search customers"`, name or mobile, case-insensitive) filters the loaded rows on the client — no new request — with "N of M customers match", a no-match message and a clear (X) button; the tiles and the footer keep the whole day's totals, and the search survives a date change. Not paged; only the newest request may update the screen; loading uses `InlineLoader`. The table card is `relative overflow-auto max-h-[70vh]` (`data-testid="aggregate-scroll"`): a long day scrolls inside the card with the headings (`thead sticky top-0`) and the totals row (`tfoot sticky bottom-0`) kept in view, plus a sticky Customer column — `relative` keeps the `sr-only` Ledger header from widening the whole page on phones; keep it.
- **Customer Credit Report** (third tab on `/reports`, `components/CustomerCreditReport.jsx`, data `GET /api/customers/report`): `DateRangePicker` (shared component, **admin defaults to today → today**, the salesperson variant to the 1st of this India month → today via `getMonthStart()`; no future dates) + an **Added by** dropdown (Everyone + everyone who has recorded entries, from `filter_options.users`). The Everyone table has a blue **Everyone** header with the dates, an initial badge per name and a recovered-% bar. Shows **either** a per-salesperson table with a **Total** row (Everyone) **or** cards (credit given, recovered, balance = credit given − recovered) when one person is chosen or there is no breakdown — never both, with the chosen person's name as a heading above the cards and **← Show everyone** beside it to go back; the table is a **By salesperson** table (`aria-label="Credit by salesperson"`, from `by_person`: credit given, recovered, recovered %, balance (credit given − recovered; negative when more was recovered than given) for the whole range; the name button filters to that person like the dropdown) and one **All entries** table — Date, Customer (+mobile), Type (Credit given / Recovered + payment mode), Products (chips with quantity and unit), Note, Added by, Amount (+ red credit / − green recovery) — paged 25 per page with `components/Pagination.jsx`. Changing the range or the person returns to page 1; only the newest request may update the screen. The cards cover the whole range, not just the page. Loading uses `InlineLoader`.
- **Duplicate-name check (Add New Customer):** while the form is open, the typed name is checked **before Save** — after the 300 ms debounce the page asks `GET /api/customers?search=<tidied name>&include_inactive=false&limit=100` and looks for an *exact* match among **active** customers (case-insensitive, runs of spaces collapsed — the same normalisation the server applies). A match shows a red `role="alert"` under the field — "A customer named “X” already exists. Open them from the list instead." — marks the input `aria-invalid` / red border and **disables Save** (Enter is ignored too); changing the name clears it. A name that merely contains another one is fine; a deleted customer is not a clash. A **failed check never blocks saving** (the server validates again), and if the server answers "already exists" on save, the same warning appears. Known-taken names are remembered per form session and cleared when the form is reopened.
- **Add New Customer** form has exactly two fields, **Name** and **Mobile**, both `required` (no opening balance, no products). Mobile is `type="tel"` with a browser-side `pattern` (optional `+`, digits/spaces/dashes, surrounding spaces allowed) as a hint only — the server enforces the real 10–15 digit rule and its message is shown on failure. Both values are trimmed before `POST /api/customers { name, mobile }`. Balances are created only through ledger entries (Add Credit); existing opening-balance rows still display and can still be reversed.

- **Customer Statement** (fourth tab on `/reports`, `components/CustomerStatementReport.jsx`, data `GET /api/customers/:id/statement`): a **Customer** dropdown (every customer incl. deleted, read via `fetchAllPages`, sorted by name) + `DateRangePicker` (defaults to today). Laid out as an account statement: letterhead with period, a four-figure summary strip, and one table (Date, Particulars, Qty, Credit given, Received, Balance) with a row group per entry — one line per product, quantity in its own column, date and amounts once — between the brought-forward and closing rows. Amounts are black (received green); the type is named only for payments and for entries with no product or note. `print:` classes keep the columns on a portrait page (iPad ignores the landscape `@page`). **Print** button (`window.print()`; controls carry `no-print`). Only the newest request may update the screen.
- **Salesperson Daily Summary** (`/sales-credit/daily-summary`, `pages/SalesDailySummary.jsx`, `SalespersonRoute`; linked by a **Daily Summary** button on the Customer Credit page): the admin `CustomerDailySummary` component rendered with `endpoint=/api/sales-credit/daily-summary`, `salesperson` — same date picker, cards, All / Credit given / Recovered views and totals, read-only and limited to the entries that salesperson recorded (the server filters; the admin page still shows everyone), with no per-customer ledger link ("Added by" is shown); back link returns to `/sales-credit`.
- **Salesperson My Credit Report** (`/sales-credit/report`, `pages/SalesCreditReport.jsx`, `SalespersonRoute`; its own sidebar tab **My Credit Report**): the `CustomerCreditReport` component with `endpoint=/api/sales-credit/report`, `salesperson` — range defaults to the **1st of this India month (`getMonthStart()`) → today**, cards (credit given, recovered, balance for the whole range) and the paged **All entries** table, limited by the server to the entries that salesperson recorded; no "Added by" filter or column. Back link returns to `/sales-credit`.
- **Salesperson Customer Credit** (`pages/SalesCredit.jsx`, `/sales-credit`, `SalespersonRoute`; nav item "Customer Credit" for salespersons): the **same split view as the admin page**: customer list on the left (`<aside aria-label="Customers">`: server-side debounced search, **one scrolling list of every customer — no pager; all pages of `GET /api/sales-credit/customers` (`limit=100`) are read** — initials avatar, mobile, balance, open row `aria-current`, collapse/expand rail) and the open customer on the right (`<section aria-label="Customer ledger">`, "Select a customer" until one is opened; mobile shown as a `tel:` call link in the header; no back button, switch customers from the list; the list balance refreshes after each saved entry). No filter chips, reorder, Add Customer or Daily Summary (the sales endpoint offers none). The open customer shows the ledger — one scrolling table, all entries read through `fetchAllPages`, no pager, no filters — and **Record Payment / Add Credit**. Rows locked for editing (no `can_edit`) are shown in **bold**. An Action column offers **edit / delete** only on entries the server marks `can_edit` (their own, today's until finalized, or an admin-unlocked date); the edit form reuses the add modal; its date can be moved to another open date (a locked one shows "This date is locked" and disables Save), and `entry_date` is sent only when changed (`PUT /api/sales-credit/customers/:id/entries/:entryId`), delete asks for confirmation. The form sends `{ type, amount, entry_date, payment_mode? | products?, note?, allow_excess? }` to `POST /api/sales-credit/customers/:id/entries`; a **Date** field (default today, `max` today) lets the salesperson record an earlier date. **Excess payment is automatic, like the admin form:** typing more than is owed shows a purple notice ("₹300.00 is more than the ₹700.00 owed. The extra ₹300.00 will be saved as advance." / "Nothing is owed. The whole ₹X will be saved as advance.") and sends `allow_excess: true`; it is never sent within what is owed or for a credit. Save is disabled while submitting (double-tap = one request; the server also refuses an identical entry within 60 s). Once the salesperson's shift or the day is locked the server answers 403 with a clear message, shown in the form like any refusal; reading stays available. A red `role="status"` banner ("Customer credit is locked for your shift today. Everything here is read-only…") shows, and **Record Payment / Add Credit are disabled**, when today's lock is on; in the form, picking a date looks up that date's lock (`readLocked`) — a locked date (admin or auto-lock) shows "This date is locked" and disables Save — and the banner shows when today's shift `credit_locked` or the day lock is on (read from `GET /api/inventory/lock/shift-lock/:today` + `/lock/:today`; either lookup failing is ignored). No add / edit / delete customer controls exist for salespersons; admins can correct any entry on `/customers`.
