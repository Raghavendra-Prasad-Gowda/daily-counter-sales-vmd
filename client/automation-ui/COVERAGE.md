# Coverage map: Vitest tests → live UI journeys

`client/src` has **592 Vitest tests in 44 files** (mocked API, run on every PR with the coverage gate). 136 mocked
page tests were removed because a journey here now proves the same thing against the real frontend, API and database
(happy-path create / edit / delete, role navigation, totals worked out from real data). A further 50 were removed as
redundant inside Vitest itself: repeats of another test (generic-fallback error text, empty states, cancel buttons),
CSS / layout class checks, trivial loader renders, and row checks already made by `InventoryForm` or `utils/balance`. A mocked test stays when it
gives something a live run cannot: failure, loading and empty states, "only the newest request updates the screen"
races, timers and debounce, MFA, browser quirks (iPad Safari ignoring `max`), drag-and-drop internals, pure units.

| Status | Meaning |
|---|---|
| ✅ Moved | The removed mocked tests are covered by the journey |
| 🔒 Stays mocked | Kept in Vitest on purpose (reason given) |

| Vitest file | Moved to | Removed (now live) | Stays mocked |
|---|---|---|---|
| `pages/Login`, `components/Layout`, `App` | `auth` | form sign-in, wrong-password message, nav per role, aria-current, user menu, logout confirm | cold-start hint, shake, MFA steps, mobile drawer, route guards for every path (`App`) |
| `pages/Categories`, `Products`, `Rates` | `catalog` | list, search, create, duplicate, edit, archive, rate add / edit / delete, past-date limits | pagination, aborted requests, generic fallbacks, uncategorised products, non-admin price hiding |
| `pages/Users` | `users` | list, search, create (admin / super admin roles, password length), edit, reset password, delete and its refusal, MFA column | super-admin demotion, require-MFA policy, server refusal messages, paging |
| `pages/Settings` | `settings` | profile view / edit / cancel, read-only username, password rules, change password, tab visibility | success notice timer, show/hide toggles, layout editor, MFA panel |
| `pages/Customers` | `customers` | list balances, open ledger, created-by chip, filters (pending / cleared / advance / today), create (trimmed, server mobile rule), duplicate name, delete / refuse / restore, reorder save, super admin balance reset (one customer; deleted customers not listed; admin has no button) | spinner, debounced search, paged loading races, collapse rail, reorder cancel / failure / keyboard moves |
| `pages/CustomerLedger` (`CustomerLedgerPanel`) | `ledger` | history and running balance, products / quantities, 50 / 75 / Full, record payment / credit, excess → advance, edit payment / credit, delete and refusal, filters | stale responses, debounce, edit prefills and empty-note / empty-products payloads, legacy reversal rows, deleted customer |
| `pages/SalesCredit`, `SalesDailySummary`, `SalesCreditReport` | `sales-credit`, `credit-summaries` | list, ledger, edit / delete own entry, call link, excess notice, record payment / credit, today locked, locked past date | double-tap guard, paged loading, server refusal texts |
| `pages/BulkEntry` | `sales-credit` | several customers' credit in one save, checked on their ledgers; items panel with quantities, by search and by brand; Review bar pinned on a short screen; recovery with Full and an excess kept as advance | refused row, locks, type switch, leave warning, keyboard-sized viewport |
| `components/CustomerCreditReport` (My Credit Report, admin Reports tab) | `credit-summaries` | month-to-date default range, own entries only (salesperson), per-salesperson summary, row filter and balance card (admin) | paging, stale responses, percentage rounding |
| `pages/CustomerDailySummary`, `CustomerCreditAggregate` | `credit-summaries` | today / past headings, totals, salesperson's own outstanding, credit and recovery views, per-salesperson tiles (balance = credit − collected) and pairs, search | future date on iPad, paging adoption, stale responses, sticky headers |
| `components/InventoryForm`, `SortableComponents`, `pages/DailyInventory` | `inventory` | row maths as you type, Midday 3 PM / route-return, Evening columns, negative warning, save / finalize confirmations, day lock and finalized state, finalize blocked until the previous shift, admin day / shift locks | NaN-safe pricing, no-rate products, dirty tracking, timeouts, layout editor drag-and-drop, 60 s polling, unsaved-changes guard |
| `pages/AggregatedInventory`, `SalespersonBreakdown`, `Reports`, `Dashboard` | `sales-reports` | shift tiles, day totals and product row, breakdown per salesperson, counter report (day / range), salesperson report, dashboard cards per role | category collapsing, empty / error states, range-picker clamping, print copy, chart grouping into "Others" |
| `pages/AuditLogs` | `audit` | filter by user / action, row details, empty day | friendly names for every action, paging, IP / outcome detail, failing filter options |
| `components/CustomerStatementReport` | `credit-summaries` | products with quantities, payment line, closing balance, fits a portrait print page | range changes, empty period, errors, stale responses |
| `utils/*`, `api/axios`, `context/AuthContext`, `Notification`, `ErrorBoundary`, `VersionChecker`, `MfaSettings` | — | — | 🔒 not yet covered live, or pure units / browser-only behaviour |

## App changes made for the suite

- `api/axios.js`: a 401 from the login or MFA endpoints no longer reloads the page (the wrong-password message used to
  vanish). Found by `auth.spec.ts`; covered in `axios.test.js` as well.
- Accessible names for controls that had none (icon buttons and unlabeled inputs): edit / archive / delete buttons on
  Categories, Products and Rates; stock inputs on the sheet; the date pickers on Daily Sales Counter, Aggregated Sales,
  Sales Breakdown, Dashboard and Reports; the salesperson selects on Reports and Sales Breakdown.
