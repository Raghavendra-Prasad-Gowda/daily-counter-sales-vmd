# 🥛 Daily Counter Sales — VMD

> A production dairy **inventory and counter-sales** platform: product and rate history, daily stock entry per
> salesperson across three shifts, shift finalisation and day locks, customer credit ledgers, financial reports and
> a full audit trail.

[![Staging pipeline](https://github.com/Raghavendra-Prasad-Gowda/daily-counter-sales-vmd/actions/workflows/staging-pipeline.yml/badge.svg?branch=develop)](https://github.com/Raghavendra-Prasad-Gowda/daily-counter-sales-vmd/actions/workflows/staging-pipeline.yml)
[![Production verify](https://github.com/Raghavendra-Prasad-Gowda/daily-counter-sales-vmd/actions/workflows/production-verify.yml/badge.svg?branch=main)](https://github.com/Raghavendra-Prasad-Gowda/daily-counter-sales-vmd/actions/workflows/production-verify.yml)
[![Dashboard build](https://github.com/Raghavendra-Prasad-Gowda/daily-counter-sales-vmd/actions/workflows/pipeline-dashboard.yml/badge.svg?branch=develop)](https://github.com/Raghavendra-Prasad-Gowda/daily-counter-sales-vmd/actions/workflows/pipeline-dashboard.yml)
[📊 Live pipeline dashboard](https://raghavendra-prasad-gowda.github.io/daily-counter-sales-vmd/)

| | |
|---|---|
| **Status** | 🟢 In production |
| **Frontend** | React 19 · Vite · Tailwind CSS → **Vercel** |
| **Backend** | Node.js · Express 5 · Prisma → **Render** |
| **Database** | PostgreSQL → **Supabase** |
| **Quality gates** | ESLint · Vitest · Playwright (mocked API) · Playwright + TypeScript (live API) · Playwright (live UI) |
| **Branching** | `feature/*` or `fix/*` → `develop` (staging) → release PR → `main` (production) |

---

## 📑 Table of contents

1. [What the system does](#-what-the-system-does)
2. [Architecture at a glance](#-architecture-at-a-glance)
3. [Repository map](#-repository-map)
4. [Documentation library](#-documentation-library)
5. [Quick start](#-quick-start)
6. [Delivery pipeline](#-delivery-pipeline)
7. [Engineering contracts](#-engineering-contracts)
8. [Support & ownership](#-support--ownership)

---

## 🎯 What the system does

```mermaid
flowchart LR
    ADM[🧑‍💼 Admin] -- products, rates, locks, reports --> VMD
    VMD{{🥛 Daily Counter Sales}} -- stock sheet per shift --> SP[🛵 Salespeople]
    SP -- stock entries, customer credit --> VMD
    VMD -- opening stock for tomorrow --> VMD
```

| Capability | Summary |
|---|---|
| 📦 **Catalogue** | Categories and products with display order; soft delete and reactivation; names unique among active products |
| 💲 **Rates** | Purchase and selling price with full history (`RateSheet` rows are never overwritten); super admins can backdate |
| 🗓️ **Daily stock** | Per salesperson, per shift: 5 AM, 12 PM (+ 3 PM and route returns) and night stock |
| ✅ **Finalise & lock** | Shifts finalise in order; the last shift's night stock becomes tomorrow's opening stock; admins lock the day |
| 💳 **Customer credit** | Admin and salesperson ledgers: credit given, payments, advances, statements, aggregated daily credit |
| 📊 **Reports** | Daily and range reports, per-salesperson reports; purchase price and profit are admin-only |
| 🔐 **Governance** | Three roles, optional TOTP MFA for admins, audit trail for destructive and financial changes |

➡️ Full business description: [docs/01-product-overview.md](docs/01-product-overview.md)

---

## 🏗️ Architecture at a glance

```mermaid
flowchart TB
    subgraph Users["👥 Users"]
        A[🧑‍💼 Admin / Super admin]
        SM[🛵 Salesperson]
    end
    subgraph Vercel["☁️ Vercel"]
        SPA[⚛️ React 19 SPA<br/>client/]
    end
    subgraph Render["☁️ Render"]
        API[🟩 Express 5 REST API<br/>server/ · /api]
    end
    subgraph Supabase["☁️ Supabase"]
        DB[(🐘 PostgreSQL)]
    end
    A & SM -->|HTTPS| SPA
    SPA -->|JSON + JWT cookie / Bearer| API
    API -->|Prisma · transactions| DB
```

➡️ Deep dive: [docs/02-system-architecture.md](docs/02-system-architecture.md)

---

## 🗂️ Repository map

```
daily-counter-sales-vmd/
├── 📄 README.md              ← you are here
├── 📚 docs/                  ← system-wide documentation (architecture, domain, security, delivery …)
├── 📊 dashboard/             ← pipeline dashboard published to GitHub Pages
├── 🟩 server/                ← Express API  ·  README + CLAUDE.md
│   └── 🧪 automation-api/    ← Playwright + TypeScript API suite against the deployed backend
├── ⚛️ client/                ← React SPA  ·  README + CLAUDE.md
│   └── 🎭 automation-ui/     ← Playwright UI suite against the deployed frontend
├── ⚙️ .github/               ← CI/CD workflows, helper scripts, Dependabot, CODEOWNERS
├── 🐳 docker-compose.yml     ← local PostgreSQL
└── 🤖 CLAUDE.md              ← engineering contract (one per component)
```

---

## 📚 Documentation library

Documentation is layered: **system → component → module**. Start at the level you need.

### 🌐 System level — [`docs/`](docs/README.md)

| # | Document | What you will learn |
|---|---|---|
| 01 | [🎯 Product overview](docs/01-product-overview.md) | Business context, users, capabilities, the daily rhythm |
| 02 | [🏗️ System architecture](docs/02-system-architecture.md) | Containers, request lifecycle, technology choices |
| 03 | [🗃️ Domain model](docs/03-domain-model.md) | Entities, relationships and invariants |
| 04 | [🔄 Business workflows](docs/04-business-workflows.md) | Stock entry, finalisation, locks, opening stock, customer credit |
| 05 | [🔐 Security model](docs/05-security.md) | Roles, JWT, MFA, rate limits, data protection |
| 06 | [🧪 Quality & testing strategy](docs/06-quality-and-testing.md) | Test pyramid, what runs where, coverage gates |
| 07 | [🚀 CI/CD & release management](docs/07-ci-cd-and-release.md) | Pipelines, quality gates, release and hotfix flow |
| 08 | [🤝 Contributing guide](docs/08-contributing.md) | Branching, commits, PR checklist, definition of done |
| 09 | [📖 Glossary](docs/09-glossary.md) | Business and technical vocabulary |
| — | [🛠️ Release pipeline setup](docs/release-pipeline.md) | One-time GitHub / Vercel / Render setup and troubleshooting |
| — | [🔎 Codebase audit](docs/CODEBASE_AUDIT.md) | Findings from the codebase review |

### 🧩 Component level

| Component | Guide | Contract |
|---|---|---|
| 🟩 Backend API | [server/README.md](server/README.md) | [server/CLAUDE.md](server/CLAUDE.md) |
| ⚛️ Frontend SPA | [client/README.md](client/README.md) | [client/CLAUDE.md](client/CLAUDE.md) |
| 🧪 API automation | [server/automation-api/README.md](server/automation-api/README.md) | [server/automation-api/CLAUDE.md](server/automation-api/CLAUDE.md) |
| 🎭 UI automation | [client/automation-ui/README.md](client/automation-ui/README.md) | [client/automation-ui/CLAUDE.md](client/automation-ui/CLAUDE.md) |

---

## ⚡ Quick start

**Prerequisites:** Node.js 22, npm, Docker (or any PostgreSQL 16).

```bash
# 1️⃣  Database
docker compose up -d

# 2️⃣  Backend  →  http://localhost:5001
cd server
npm install
# create server/.env: DATABASE_URL, DIRECT_URL, JWT_SECRET, CLIENT_URL, ROOT_SUPER_ADMIN_USERNAME/PASSWORD (see CLAUDE.md §10)
npx prisma migrate deploy
node prisma/seed.js           # 44 dairy products
npm start

# 3️⃣  Frontend →  http://localhost:5173
cd ../client
npm install
echo "VITE_API_URL=http://localhost:5001" > .env
npm run dev

# 4️⃣  Tests
cd ../server && npm run test:coverage   # mocked API specs + coverage gate
cd ../client && npm run test:coverage   # Vitest + React Testing Library + coverage gate
```

Sign in with the `ROOT_SUPER_ADMIN_USERNAME` / `ROOT_SUPER_ADMIN_PASSWORD` you set in `server/.env`.

➡️ Full setup per component: [server/README.md](server/README.md) · [client/README.md](client/README.md)

---

## 🚀 Delivery pipeline

```mermaid
flowchart LR
    F[🌿 feature/* branch] -->|PR| PC{✅ pr-checks}
    PC -->|green → auto-merge| DEV[(develop)]
    DEV -->|auto-deploy| TEST[🧪 Staging env]
    TEST --> SP[staging-pipeline<br/>API → UI automation]
    SP -->|Staging Verified| REL[📝 Release PR<br/>develop → main]
    REL -->|👤 approval + merge commit| MAIN[(main)]
    MAIN -->|auto-deploy| PROD[🏭 Production]
    PROD --> PV[production-verify<br/>read-only smoke]
    PV --> TAG[🏷️ vX.Y.Z release]
```

➡️ [docs/07-ci-cd-and-release.md](docs/07-ci-cd-and-release.md) · one-time setup: [docs/release-pipeline.md](docs/release-pipeline.md)

---

## 📐 Engineering contracts

Every component has a `CLAUDE.md` with **binding** rules for humans and AI assistants alike. Documentation
explains; the contracts decide.

| Contract | Scope |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Whole system — domain model, engineering principles, security, definition of done |
| [server/CLAUDE.md](server/CLAUDE.md) | Backend structure, middleware, routes, errors, migrations |
| [client/CLAUDE.md](client/CLAUDE.md) | Frontend structure, data access, routing |
| [server/automation-api/CLAUDE.md](server/automation-api/CLAUDE.md) | API automation rules and tags |
| [client/automation-ui/CLAUDE.md](client/automation-ui/CLAUDE.md) | UI automation rules |

**The five rules that matter most**

1. 🧱 Controllers use `asyncHandler` + `AppError`, inputs are validated with Zod at the boundary.
2. ⚛️ Any change to more than one table runs in one `prisma.$transaction`.
3. 🕰️ Business dates are **IST** — use `client/src/utils/dateUtils.js`, never a bare `new Date()`.
4. 💲 Rates are read through `getRatesMapForDate()`; `purchase_price` never reaches a non-admin.
5. 🧪 Every change ships with tests: mocked spec + live automation spec, both suites green with the coverage gate.

---

## 🛟 Support & ownership

| Topic | Where |
|---|---|
| Code owner | `.github/CODEOWNERS` (requested on every PR) |
| Pipeline problems | [docs/release-pipeline.md § Troubleshooting](docs/release-pipeline.md#troubleshooting) |
| Dependency updates | Dependabot (weekly, grouped minor/patch) → `develop` |
| Security reports | Do not open a public issue — contact the repository owner directly |
