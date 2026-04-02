# CLAUDE.md — Daily Sales Counter

## What This App Does
A full-stack dairy inventory management system for tracking daily stock levels across multiple shifts (5 AM, 12 PM, 3 PM). Manages products (milk, ghee, paneer, dairy byproducts), pricing, salesperson routes, shift locking, and financial reports.

## Tech Stack
| Layer | Technology |
|-------|-----------|
| Frontend | React 19, Vite, Tailwind CSS, React Router, Axios |
| Backend | Node.js, Express 5, Prisma ORM |
| Database | PostgreSQL (Supabase in production) |
| Auth | JWT (httpOnly cookies + localStorage) |
| Validation | Zod schemas |
| Testing | Playwright (e2e, API-level) |
| Deployment | Backend → Render, Frontend → Vercel |

## Project Structure
```
daily-counter-sales-vmd/
├── client/                  # React frontend
│   └── src/
│       ├── pages/           # Route-level page components
│       ├── components/      # Reusable UI components
│       ├── context/         # AuthContext (global auth state)
│       ├── api/axios.js     # Axios instance with JWT interceptors
│       └── utils/dateUtils.js # India timezone helpers
├── server/                  # Node.js/Express backend
│   ├── controllers/         # Business logic handlers
│   ├── routes/              # Express route definitions (thin, no logic)
│   ├── middleware/          # auth.middleware.js (verifyToken, isAdmin, isSuperAdmin)
│   ├── utils/               # validate.js (Zod), calculations.js, AppError.js
│   ├── lib/prisma.js        # Singleton Prisma client
│   ├── prisma/schema.prisma # DB models
│   ├── scripts/             # seed-super-admin.js, lock-previous-dates.js
│   ├── tests/playwright/    # Playwright e2e test specs
│   ├── app.js               # Express setup (CORS, rate limiting, routes, error handler)
│   └── index.js             # Server entry point
```

## Key Domain Concepts
- **Shifts**: Morning / Midday / Evening — each shift has its own users and stock columns
- **Shift Locking**: Admin can lock a shift to prevent further edits
- **Opening Stock Propagation**: Previous day's `night_stock` auto-carries as next shift's opening stock
- **Roles**: `salesperson` → view/edit own shift; `admin` → full access; `super_admin` → override everything
- **Rate Sheets**: Purchase and selling prices per product with effective dates

## Local Development

### Backend
```bash
cd server
npm install
# Set up .env (see server/.env.example)
npx prisma migrate deploy
node prisma/seed.js   # seeds 44 dairy products
npm start             # runs on http://localhost:5001
```

### Frontend
```bash
cd client
npm install
# .env: VITE_API_URL=http://localhost:5001
npm run dev           # runs on http://localhost:5173
```

### Run Tests
```bash
cd server
npm test   # Playwright e2e tests
```

## Environment Variables

### Server
| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | Prisma DB connection (with pooling) |
| `DIRECT_URL` | Direct DB connection (for migrations) |
| `JWT_SECRET` | JWT signing key |
| `CLIENT_URL` | CORS whitelist (comma-separated origins) |
| `SUPER_ADMIN_USERNAME` | Seeded on startup |
| `SUPER_ADMIN_PASSWORD` | Min 8 chars |
| `NODE_ENV` | `development` or `production` |

### Client
| Variable | Purpose |
|----------|---------|
| `VITE_API_URL` | Backend base URL |

## Architecture Conventions
- **MVC pattern**: Thin routes → controllers handle logic → Prisma for DB
- **Error handling**: `AppError` class + `asyncHandler` wrapper + global error handler in `app.js`
- **Validation**: All inputs validated via Zod schemas in `server/utils/validate.js`
- **Auth flow**: JWT attached via Axios interceptor; 401 triggers logout in `AuthContext`
- **DB access**: Always use the singleton `lib/prisma.js` — never create a new Prisma client
- **Dates**: Always use `getIndiaDate()` from `client/src/utils/dateUtils.js` — never `new Date()` directly
- **Naming**: snake_case in DB, camelCase in JS
- **Security**: Bcrypt (10 rounds), Helmet headers, rate limiting (5000 req/15min on API, 20/hr on login)

## Important Files
| File | Role |
|------|------|
| `server/prisma/schema.prisma` | All DB models |
| `server/app.js` | Express config, middleware stack, global error handler |
| `server/middleware/auth.middleware.js` | JWT verification and role guards |
| `server/utils/validate.js` | All Zod schemas + `validate()` and `parseId()` helpers |
| `server/utils/calculations.js` | Inventory calculation logic |
| `client/src/context/AuthContext.jsx` | Global auth state |
| `client/src/api/axios.js` | Axios instance with interceptors |
| `client/src/App.jsx` | Route definitions, `ProtectedRoute`, `AdminRoute` |
