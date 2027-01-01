# 🏗️ System architecture

[⬅️ Documentation library](README.md) · [01](01-product-overview.md)

## Containers

```mermaid
flowchart LR
    B[🌐 Browser] --> V[⚛️ React 19 SPA<br/>Vercel]
    V -->|Axios · JWT| R[🟩 Express 5 API<br/>Render]
    R -->|Prisma| S[(🐘 PostgreSQL<br/>Supabase)]
```

| Container | Technology | Notes |
|---|---|---|
| SPA (`client/`) | React 19, Vite, Tailwind, React Router v7, Axios, dnd-kit | Shared Axios instance with a 90 s timeout for Render cold starts |
| API (`server/`) | Node.js, Express 5, Prisma, Zod, Winston + Morgan | Thin routes → controllers → Prisma; global error handler |
| Database | PostgreSQL on Supabase | Pooled `DATABASE_URL`, direct `DIRECT_URL` for migrations |

## Request lifecycle

```mermaid
flowchart LR
    R[request] --> H[helmet] --> C[error alerts + CORS] --> M[request log] --> L[rate limits] --> P[cookie + JSON parsers]
    P --> RT[route] --> AUTH[verifyToken · role guard] --> V[Zod validate] --> CT[controller] --> DB[(Prisma)]
    CT --> E[global error handler]
```

1. Middleware order in `server/app.js` is fixed (helmet first, rate limiters before routes).
2. Role guards live on the route (`[verifyToken, isAdmin]`), never inside a controller.
3. Controllers validate with `validate(schemas.x, req, res)` and exit when it returns `null`.
4. Operational errors are `AppError(message, status)`; anything else becomes a 500 with no internals leaked.

## Cross-cutting rules

| Concern | Rule |
|---|---|
| Atomicity | Any change to more than one table runs in one `prisma.$transaction` |
| Dates | Business days are IST; the client uses `dateUtils.js`, the server compares dates as `YYYY-MM-DD` |
| Rates | Always through `getRatesMapForDate(date)` |
| Logging | Winston, never `console.log` |
| Build version | Shown in the sidebar, login page and `GET /health` |

Next: [03 — Domain model](03-domain-model.md)
