# ⚛️ Client — React SPA

React 19 · Vite · Tailwind CSS · React Router v7 · Axios. Binding rules: [CLAUDE.md](CLAUDE.md). System docs:
[../docs/README.md](../docs/README.md).

## Run it

```bash
cd client
npm install
echo "VITE_API_URL=http://localhost:5001" > .env
npm run dev                # http://localhost:5173
```

| Variable | Required | Purpose |
|---|:---:|---|
| `VITE_API_URL` | ✅ | Backend base URL. Without it the app falls back to `http://localhost:5001` |
| `VITE_APP_VERSION` | | Overrides the version label |

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | Dev server |
| `npm test` | Vitest + React Testing Library (jsdom) |
| `npm run test:coverage` | Same, with the coverage gate used in CI |
| `npm run lint` | ESLint |
| `npm run build` | Production build |

## Layout

```
client/
├── src/App.jsx              # route tree, ProtectedRoute, AdminRoute
├── src/context/             # AuthContext → useAuth()
├── src/api/axios.js         # the one shared Axios instance (JWT interceptors, 90 s timeout)
├── src/pages/ · components/ # route pages · reusable UI, each with a *.test.jsx
├── src/utils/               # dateUtils.js (IST helpers), sheetFormat.js, balance.js, constants.js
└── automation-ui/           # live UI suite → README.md
```

## Rules that matter

- Dates come from `utils/dateUtils.js`, never a bare `new Date()`.
- API calls go through `api/axios.js`, never a new Axios instance.
- Show `err.response?.data?.message`, falling back to a friendly message.
- Non-admins never hold `purchase_price` in state.
