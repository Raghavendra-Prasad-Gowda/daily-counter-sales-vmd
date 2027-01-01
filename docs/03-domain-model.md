# 🗃️ Domain model

[⬅️ Documentation library](README.md) · [02](02-system-architecture.md)

```mermaid
erDiagram
    Shift ||--o{ User : "has"
    User ||--o{ DailyInventory : "enters"
    Category ||--o{ Product : "groups"
    Product ||--o{ RateSheet : "priced by"
    Product ||--o{ DailyInventory : "counted in"
    Shift ||--o{ ShiftLock : "locked per day"
    InventoryLock ||--|| DailyInventory : "locks a day"
    Customer ||--o{ CustomerLedgerEntry : "ledger"
    CustomerLedgerEntry ||--o{ CustomerLedgerEntryProduct : "items"
    User ||--o{ AuditLog : "acts"
```

| Entity | Meaning | Invariants |
|---|---|---|
| `Shift` | Morning / Midday / Evening with `display_order` and `is_last_shift` | Exactly one last shift; each salesperson has one shift |
| `User` | `salesperson`, `admin`, or `admin` + `is_super_admin` | Super admins are never deleted; the root super admin cannot be demoted |
| `Category`, `Product` | Catalogue with `display_order` and `is_active` | Category names unique; active product names unique (case-insensitive) |
| `RateSheet` | Purchase and selling price from an `effective_date` | Immutable history; `is_current` marks the rate in force and any scheduled ones; changing the date adds a row |
| `DailyInventory` | One row per product, date, user and shift | `total = opening + 5am + 12pm + 3pm + route_return`; `remaining = total − night_stock`; quantities are within ±9,999,999 |
| `ShiftLock` | A finalised shift on a day | Shifts finalise in `display_order` |
| `InventoryLock` | A locked day | Locking creates next day's opening-stock system rows in the same transaction |
| `Customer`, `CustomerLedgerEntry` | Credit ledger | Balance = sum of `signed_amount`; negative is an advance; corrections by edit or delete, audited |
| `AuditLog` | Who, what, old and new values | Written for destructive and financial changes |
| `AppSettings` | Key-value application settings | Admin-editable |

Next: [04 — Business workflows](04-business-workflows.md)
