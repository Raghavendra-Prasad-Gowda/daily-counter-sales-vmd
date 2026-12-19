# 📖 Glossary

[⬅️ Documentation library](README.md)

| Term | Meaning |
|---|---|
| **Shift** | One of Morning (5 AM), Midday (12 PM) or Evening; carries `display_order` and `is_last_shift` |
| **Opening stock** | Stock carried in from the previous night; created as system rows when a day is locked |
| **System row** | A `DailyInventory` row with `is_system_row = true`, created by the system (user id 1) |
| **Night stock** | What is left at the end of the last shift; becomes tomorrow's opening stock |
| **Route return** | Stock brought back from a route during the Midday shift |
| **Finalise** | A salesperson closes their shift; it becomes read-only (a shift lock) |
| **Day lock** | An admin (or the auto-lock) closes the whole day |
| **Rate sheet** | The price history of a product; one row is current |
| **Backdate** | Setting a rate's effective date in the past; super admins only |
| **Advance** | A customer balance below zero caused by a confirmed overpayment |
| **Ledger entry** | One credit, payment or correction in a customer's ledger |
| **Staging / testing environment** | The deployment built from `develop`, tested by the live suites |
| **Gate** | The set of live tests that must pass for "Staging Verified" |
| **`@smoke`** | A read-only live test that may run against production |
| **IST** | Indian Standard Time, the zone business dates are calculated in |
