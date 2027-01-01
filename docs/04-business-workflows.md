# 🔄 Business workflows

[⬅️ Documentation library](README.md) · [03](03-domain-model.md)

## Daily stock entry

```mermaid
flowchart TD
    S[Salesperson saves the sheet] --> V{Quantities valid?<br/>number within ±9,999,999, or blank}
    V -- no --> E1[400 refused]
    V -- yes --> P{Every product exists?}
    P -- no --> E2[400 Unknown product]
    P -- yes --> L{Day or shift locked?}
    L -- yes --> E3[403]
    L -- no --> U[(upsert rows<br/>in one transaction)]
```

Stock received goes to the shift's own column (Morning `stock_5am`, Midday `stock_12pm`, Evening `stock_3pm`; Midday's 3 PM delivery also goes to `stock_3pm`). Every shift records what is left in `night_stock`.

## Finalise and lock

```mermaid
flowchart LR
    M[Morning finalises] --> D[Midday finalises] --> E[Evening finalises]
    E -->|last shift| PROP[Night stock summed per product]
    PROP --> NEXT[(Next day opening stock)]
    A[Admin locks the day] --> PROP
```

- A shift can finalise only after every earlier shift is locked.
- Locking a day and creating tomorrow's opening rows are one transaction; if either fails, neither happens.
- Unlocking a day clears the next day's opening stock again.
- At 1 AM India every earlier day is closed for salespersons: the day and each shift's stock and customer credit are locked, submitted or not. An admin can unlock; the unlock lasts until the next 1 AM.

## Customer credit

| Step | Admin | Salesperson |
|---|---|---|
| Add a customer | ✅ | — |
| Give credit / record payment | ✅ (any date up to today, no locks) | ✅ (today, or an earlier date that is still open) |
| Overpayment | Kept as an **advance** after confirmation | Kept as an advance |
| Edit / delete an entry | ✅ any entry, audited | Own entries while the date is open, audited |
| Statement, report, daily summary | ✅ | Own entries only |

Next: [05 — Security model](05-security.md)
