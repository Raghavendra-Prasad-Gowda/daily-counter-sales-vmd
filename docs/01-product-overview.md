# 🎯 Product overview

[⬅️ Documentation library](README.md)

Daily Counter Sales VMD is the stock and counter-sales system of a dairy business. Salespeople count stock at
their shift, admins keep the catalogue and prices, and the system works out what was sold, what it was worth and
what carries over to tomorrow.

## 👥 Users

| Role | Who | Can do |
|---|---|---|
| `salesperson` | Counter and route staff, one shift each | Enter and view **their own** shift's stock, finalise their shift, record customer credit and payments, view reports without cost or profit |
| `admin` | Owner / manager | Everything above for all shifts, plus products, categories, rates, users, locks, reports with cost and profit, customer ledgers |
| `super_admin` | An admin with the `is_super_admin` flag | Admin plus creating admins, backdating rates, audit log, requiring MFA for other admins |

## 📦 Capabilities

| Capability | Summary |
|---|---|
| Catalogue | Categories and products, display order, soft delete, reactivation |
| Rates | Purchase and selling price with effective dates and full history |
| Daily stock | Stock at 5 AM, 12 PM, 3 PM, route returns and night stock, per salesperson |
| Shift finalisation | Shifts finalise in order; finalised shifts are locked |
| Day lock | Admin (or the 1 AM auto-lock) locks a day; tomorrow's opening stock is created |
| Customer credit | Credit given, payments, advances, statements, daily aggregate |
| Reports | Daily, range and per-salesperson; cost and profit for admins only |
| Audit trail | Who changed what, with old and new values |

## ⏰ The daily rhythm

```mermaid
sequenceDiagram
    participant M as 🌅 Morning (5 AM)
    participant D as ☀️ Midday (12 PM)
    participant E as 🌙 Evening
    participant A as 🧑‍💼 Admin
    participant S as ⚙️ System
    M->>M: enter stock received, finalise
    D->>D: enter 12 PM + 3 PM stock and route returns, finalise
    E->>E: enter night stock, finalise
    E->>S: last shift finalised
    A->>S: lock the day
    S->>S: opening stock for tomorrow = sum of night stock
```

Next: [02 — System architecture](02-system-architecture.md)
