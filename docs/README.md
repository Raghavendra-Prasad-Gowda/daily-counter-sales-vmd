# 📚 Daily Counter Sales Documentation Library

> System-wide documentation for Daily Counter Sales VMD. Component guides live next to the code they describe;
> this folder explains how the pieces fit together.

[⬅️ Back to repository README](../README.md)

---

## 🧭 How this library is organised

```mermaid
flowchart LR
    subgraph Understand["1️⃣ Understand"]
        D01[01 Product overview]
        D02[02 Architecture]
        D03[03 Domain model]
        D04[04 Business workflows]
    end
    subgraph Build["2️⃣ Build safely"]
        D05[05 Security]
        D06[06 Quality & testing]
        D08[08 Contributing]
    end
    subgraph Ship["3️⃣ Ship"]
        D07[07 CI/CD & release]
    end
    Understand --> Build --> Ship
```

| # | Document | Audience | Purpose |
|---|---|---|---|
| 01 | [🎯 Product overview](01-product-overview.md) | Everyone | Business context, users and capabilities |
| 02 | [🏗️ System architecture](02-system-architecture.md) | Engineers | Containers, request lifecycle, technology choices |
| 03 | [🗃️ Domain model](03-domain-model.md) | Engineers, analysts | Entities, relationships and invariants |
| 04 | [🔄 Business workflows](04-business-workflows.md) | Engineers, operations | End-to-end process flows |
| 05 | [🔐 Security model](05-security.md) | Engineers, reviewers | Identity, access, protection controls |
| 06 | [🧪 Quality & testing strategy](06-quality-and-testing.md) | Engineers, QA | Test pyramid and quality gates |
| 07 | [🚀 CI/CD & release management](07-ci-cd-and-release.md) | Engineers, release managers | Pipelines and promotion |
| 08 | [🤝 Contributing guide](08-contributing.md) | Contributors | Workflow and definition of done |
| 09 | [📖 Glossary](09-glossary.md) | Everyone | Shared vocabulary |
| — | [🛠️ Release pipeline setup](release-pipeline.md) | Repository admins | One-time setup + troubleshooting |
| — | [🔎 Codebase audit](CODEBASE_AUDIT.md) | Engineers | Findings from the codebase review |

## 🧩 Component documentation

| Component | Entry point | Contract |
|---|---|---|
| 🟩 Backend API | [server/README.md](../server/README.md) | [server/CLAUDE.md](../server/CLAUDE.md) |
| ⚛️ Frontend SPA | [client/README.md](../client/README.md) | [client/CLAUDE.md](../client/CLAUDE.md) |
| 🧪 API automation | [server/automation-api/README.md](../server/automation-api/README.md) | [server/automation-api/CLAUDE.md](../server/automation-api/CLAUDE.md) |
| 🎭 UI automation | [client/automation-ui/README.md](../client/automation-ui/README.md) | [client/automation-ui/CLAUDE.md](../client/automation-ui/CLAUDE.md) |
| 📈 Grafana dashboard and log shipping | [grafana/README.md](grafana/README.md) | — |

## ✍️ Documentation standards

| Standard | Rule |
|---|---|
| 📍 Location | System concerns here; component concerns next to the component; binding rules in `CLAUDE.md` |
| 📐 Diagrams | Mermaid only (renders on GitHub, diffs as text) |
| 🔗 Links | Relative links only, so docs work on any branch |
| 🔄 Freshness | A PR that changes behaviour updates the affected doc in the same PR |
| 🧾 Source of truth | Code > `CLAUDE.md` > docs. If they disagree, fix the doc |
| 🏷️ Naming | `NN-kebab-case.md` for ordered system docs, `kebab-case.md` elsewhere |
