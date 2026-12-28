# DataLens AI

![DataLens AI](public/landingpage.png)

**Zero-Row Privacy Database Intelligence Platform.**  
Connect any local or cloud SQL database (`PostgreSQL`, `MySQL`, `Snowflake`), review and enrich AI understanding before anything builds, configure your dashboard intent, design SQL visually on an interactive FK diagram, chat via Hybrid RAG with inline read-only SQL, and inspect lineage, quality, performance, and evaluations — **without ever sending raw database rows to an AI provider**.

---

## Visual Platform Architecture

```mermaid
flowchart LR
    subgraph Sources["1. Hybrid Sources (/connect)"]
        A1["Cloud SQL\n(Neon, RDS, Supabase, Snowflake)"]
        A2["Local SQL\n(Outbound HTTPS Bridge)"]
        A3["Schema-Only\n(.sql DDL Upload)"]
        A4["Spreadsheets\n(Excel / CSV Import)"]
    end

    subgraph Onboarding["2. Human-in-the-Loop Onboarding"]
        B1["Stage 1: AI Understanding\n& Enrichment Review"]
        B2["Stage 2: Dashboard Intent\n& Analytics Config"]
    end

    subgraph Core["3. Shared Intelligence Layer"]
        C1["Canonical Metadata\n& Data Dictionary"]
        C2["Semantic Domains,\nGlossary & Metric Registry"]
        C3["Neo4j Lineage Graph\n+ Schema Snapshots"]
        C4["pgvector Hybrid RAG\n(Vector + BM25 + RRF)"]
        C5["Local L1 LRU +\nBrowser Cache"]
    end

    subgraph Experience["4. Unified Workspace"]
        D1["AI Dashboard Architect\n(12 Tools + Per-Chart Q&A)"]
        D2["Unified SQL Studio\n(Visual FK Canvas + SQL + AI + Charts)"]
        D3["Streaming RAG Chat\n(Inline Read-Only SQL)"]
        D4["Quality, EXPLAIN,\nChanges & Impact"]
        D5["Evals, Team RBAC,\nSettings & MCP (16 Tools)"]
    end

    Sources --> B1 --> B2
    B1 --> Core
    B2 --> D1
    Core --> Experience
```

---

## Two-Stage Onboarding Flow

DataLens never blindly guesses what your business means or dumps a generic dashboard immediately after connecting.

```mermaid
flowchart TD
    Connect["Connect DB\n(Credentials / URI / Local Bridge / .sql)"] --> Scan["Metadata-Only Scan\n(Schemas, Tables, Columns, PK/FK, Indexes)"]
    Scan --> Stage1["Stage 1: AI Understanding Panel\n(/connect/review/[id])"]
    Stage1 --> Edit["User Reviews, Edits Descriptions,\nAnswers Ambiguities & Adds Business Context"]
    Edit --> Approve["User Approves Understanding\n(Builds Dictionary, Glossary, Metrics, Graph, RAG)"]
    Approve --> Stage2["Stage 2: Dashboard Intent Config\n(/connect/dashboard-intent/[id])"]
    Stage2 --> Intent["Objectives · Tables & Joins · Audience\nChart Types · Metrics · Dimensions · Time"]
    Intent --> Build["Tailored AI Dashboard Generation\n(Stage 1 + Stage 2 Combined)"]
    Build --> Workspace["Ready Workspace (/dashboard)"]
```

---

## Zero-Row Privacy Boundary

Raw database rows are **never** sent to Gemini, Groq, Mixedbread, or `pgvector`. This invariant is enforced server-side by `assertNoRowLevelData()`.

```mermaid
sequenceDiagram
    actor User as User Browser
    participant App as DataLens Server Actions
    participant DB as Connected SQL Database
    participant AI as Gemini / Groq / Mixedbread

    User->>App: Ask question / Build dashboard / Visual SQL
    App->>AI: Structural metadata ONLY (zero rows)
    AI-->>App: Descriptions, diagram plan, or read-only SQL blueprint
    App->>App: AST & snapshot validation + read-only + LIMIT + timeout
    App->>DB: Execute parameterized read-only query (pooled)
    DB-->>App: Rows (memory only — never stored or sent to AI)
    App-->>User: Live rows + local aggregate stats (cached in L1 LRU)
```

| Surface | What the AI Sees | Where Raw Rows Go |
|---------|------------------|-------------------|
| **Stage 1 & Data Dictionary** | Schemas, tables, views, columns, types, PK/FK, indexes, comments, estimated counts | Never fetched |
| **AI Dashboard & Visual SQL** | Metadata + approved glossary/rules (outputs validated SQL / diagram JSON) | Executed server-side → sent straight to browser |
| **Chat Inline SQL & Ask this Chart** | Chart SQL + table metadata + local TypeScript stats (`min`/`max`/`avg`/`sum`/`trend %`/`count`) | Stay in server memory / browser only |

---

## Per-User & Per-Connection Caching Architecture

Fast repeat loads with **zero external Redis setup** — strictly isolated by `(userId, connectionId)` (with optional `workspaceId` scoping via `dl:v2:w:<ws>:u:<user>:c:<conn>:...`) and automatically invalidated on changes using an O(1) version epoch.

```mermaid
flowchart LR
    UI["Browser UI"] --> BC["Browser localStorage Cache\n(Connections list · 120s TTL)"]
    UI --> SA["Server Action"]
    SA --> L1["Server Local LRU Cache\n(500 entries · O(1) epoch invalidation)"]
    L1 -->|Cache Hit| UI
    L1 -->|Cache Miss| DB["Pooled Read-Only SQL DB"]
    DB --> L1 --> UI
```

- **Dashboard widgets** (`executeDashboardWidgetsBatchAction`): cached per `(userId, connectionId, widgetId + SQL + filters)` for `180s` — only cache misses query the DB.
- **Dashboard list**: cached for `120s`, auto-invalidated on create/rebuild/delete.
- **SQL Studio context**: snapshot + Stage 1 summary cached for `300s` (saved queries remain live).
- **Connection Settings updates/deletes**: invalidate that connection's cache immediately in O(1).

---

## Core Capabilities

### 1. Hybrid Local, Cloud & Schema-Only Connections (`/connect`)
- **Cloud SQL** (`Neon`, `Supabase`, `RDS`, `Snowflake`) with auto SSL detection.
- **Local SQL** (`localhost`, `127.0.0.1`, Docker, LAN) via **Host & Credentials** or **One-Command Outbound HTTPS Local Bridge** (zero port forwarding; passwords stay local).
- **Zero-Tunnel `.sql` Upload** (`ddl-parser.ts`) & **Excel / CSV Importer**.
- **Duplicate detection popup** (`uriFingerprint` HMAC-SHA256): **Continue**, **Refresh**, or **Rescan**.
- **Optional BYO Neo4j** per connection (or auto-isolated graph namespace).

### 2. Unified SQL Studio (`/dashboard/visual-studio/[connectionId]`)
Merged the legacy Text-to-SQL Studio and Query Runner into one full-width, borderless IDE workspace (with a click-to-open main sidebar drawer):
- **Database Explorer (Left)**: schema-grouped, searchable tables/columns, PK/FK badges, row counts, drag-and-drop & double-click add.
- **Blueprint Query Canvas (Center-Top)**: crisp graph-paper grid, **`*(All Columns)`** checkboxes, unclipped `12px` draggable circle handles, position-aware smooth-step join lines, diamond FK vs manual join indicators, native zoom/minimap controls, and **Auto-Load**.
- **AI Diagram Builder**: describe a query in plain English → strict JSON schema contract builds tables, verified FK joins, `WHERE` filters, `GROUP BY`, `ORDER BY`, and `LIMIT` directly onto the canvas (zero raw rows).
- **Document Outline (Right)**: live searchable query tree (`Selection`, `Joins` as `src → tgt`, `From`, `Where`).
- **Bottom Tabbed Dock**: **`Selection` | `Joins` (with live FK re-verification & `+ Add Join` dropdowns) | `Where` (nested AND/OR groups) | `Group By` | `Having` | `Order By` | `SQL` (syntax-highlighted + honest SQL-Only Mode fallback) | `Results` (paginated + CSV export) | `Chart` (Bar / Line / Area via Recharts)**.
- **Undo/Redo** + **Save / Reopen Queries**. Legacy `/dashboard/studio` routes cleanly redirect here.

### 3. Two-Stage Guided Onboarding
- **Stage 1 — AI Understanding & Enrichment** (`/connect/review/[connectionId]`): editable overview, domains, table/column meanings, relationships, metrics, business rules, ambiguities, and extra business context.
- **Stage 2 — Dashboard Intent & Analytics Configuration** (`/connect/dashboard-intent/[connectionId]`): 7-section consultation (`A–G`: Objectives + AI Goal Interpreter, **Tables & Joins** combination builder, Audience & depth, Visualization types & count, Metrics & calculations, Dimensions & time range, Final layout/filters) with sticky **Live Blueprint Summary**.

### 4. AI Dashboard Architect (`/dashboard`)
- **12-tool agent** (`get_data_dictionary`, `validate_widget_sql`, `add_dashboard_filter`, plus 9 chart tools: `kpi`, `bar`, `line`, `area`, `pie`, `scatter`, `radar`, `composed`, `table`).
- **Data Focus & Table Combination Builder**: pick **priority tables**, **preferred columns/features**, and **custom focus tags**, plus quick-add verified FKs or compose custom `INNER`/`LEFT`/`RIGHT` table joins mapped to your preferred chart/table type — available in both Stage 2 onboarding and as a collapsible panel inside `/dashboard`.
- Consumes **both** Stage 1 approved understanding and Stage 2 intent config.
- Global parameterized filters (`$1` / `?`), **Rebuild All**, and **per-chart "Ask this Chart" Q&A** (aggregate stats only).

### 5. Hybrid RAG Chat Agent (`/dashboard/chat/[connectionId]`)
- Streaming Vercel AI SDK v6 + **Gemini 2.5 Flash** over **PostgreSQL `pgvector`** (`1024`-dim HNSW + BM25 + Reciprocal Rank Fusion + 1-hop FK expansion).
- 11-intent routing + glossary synonym injection.
- **Custom Markdown & table rendering** (no raw LaTeX leaks) + **inline read-only SQL execution** directly inside chat responses (`DB → browser`, zero rows returned to the LLM).

### 6. Intelligence, Engineering & Governance Suite
- **Semantic Intelligence Center** (`/dashboard/intelligence/[connectionId]`): entity categories, domain grouping, review queue, coverage metrics.
- **Business Glossary** (`/dashboard/glossary/[connectionId]`) & **Metric Registry** (`/dashboard/metrics/[connectionId]`): synonyms, formulas, circular-dependency & blast-radius checks.
- **SQL Performance Center** (`/dashboard/performance/[connectionId]`): native PostgreSQL & MySQL `EXPLAIN` JSON plan analyzer + index trade-offs.
- **Lineage Explorer** (`/dashboard/lineage/[connectionId]`), **Schema Change Center** (`/dashboard/changes/[connectionId]`), **Playground**, **Impact Simulator**, and **Quality Audit**.
- **AI Evaluations** (`/dashboard/evaluations/[connectionId]`): deterministic Text-to-SQL & RAG evaluation suites.
- **Team & Workspace RBAC** (`/dashboard/team/[connectionId]`): multi-user `workspaces` + `workspace_memberships` (`owner`, `admin`, `editor`, `analyst`, `viewer`), server-side `requireWorkspacePermission()` gating on SQL execution & mutations, **owner-only** connection deletion, documentation comments & credential-scrubbed audit trail.
- **MCP & Integrations** (`/dashboard/integrations/[connectionId]`): live provider health + 16 read-only MCP tools for Cursor, VS Code & Antigravity.
- **Connection Settings** (`/dashboard/settings/[connectionId]`): rename, edit notes, Stage 1/2 quick links, redacted endpoint details, and **Danger Zone** deletion requiring typed **`delete my connection`** confirmation (cascades FK + cleans non-FK tables; never touches the source SQL DB).

---

## Routes

| Route | Purpose |
|-------|---------|
| `/` | Landing page (updated for full DataLens AI platform) |
| `/connect` | Hybrid cloud, local, Local Bridge, `.sql` upload & Excel/CSV onboarding |
| `/connect/review/[connectionId]` | Stage 1: AI Understanding & Enrichment review |
| `/connect/dashboard-intent/[connectionId]` | Stage 2: Dashboard Intent & Analytics configuration |
| `/dashboard` | AI Dashboard Architect (default workspace) |
| `/dashboard/visual-studio/[connectionId]` | Unified **SQL Studio** (Visual + SQL + AI + Results + Chart) |
| `/dashboard/studio/[connectionId]` | Redirects to `/dashboard/visual-studio/[connectionId]` |
| `/dashboard/chat/[connectionId]` | Streaming Zero-Row Privacy Chat Agent (with inline SQL) |
| `/dashboard/intelligence/[connectionId]` | Semantic Intelligence Center |
| `/dashboard/tables/[id]` | Schema explorer & 3-column AI Data Dictionary |
| `/dashboard/tables/[id]/document` | Fullscreen Reference Manual portal |
| `/dashboard/glossary/[connectionId]` | Business Glossary |
| `/dashboard/metrics/[connectionId]` | Metric Registry & dependency scan |
| `/dashboard/performance/[connectionId]` | SQL EXPLAIN & Performance Center |
| `/dashboard/lineage/[connectionId]` | Interactive ER & lineage graph |
| `/dashboard/quality/[connectionId]` | Deterministic quality audit & health score |
| `/dashboard/changes/[connectionId]` | Schema Change Center (snapshots & diffs) |
| `/dashboard/playground/[connectionId]` | Schema simulation sandbox |
| `/dashboard/impact/[connectionId]` | Downstream impact simulator |
| `/dashboard/evaluations/[connectionId]` | AI Evaluation runs & history |
| `/dashboard/team/[connectionId]` | Workspace roles, comments & audit trail |
| `/dashboard/integrations/[connectionId]` | MCP & Integrations Center |
| `/dashboard/settings/[connectionId]` | Connection Settings & typed delete confirmation |
| `/api/chat-agent` | Streaming AI Chat Agent endpoint |
| `/api/bridge/{session,script,sync}` | Outbound HTTPS Local Bridge endpoints |
| `/api/auth/[...all]` | Better Auth handler |

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| Framework | Next.js `16.5.3` (App Router + Turbopack), React `19.3.1`, TypeScript `5` |
| Styling | Tailwind CSS `v4`, Radix UI / shadcn/ui, Framer Motion, Albert Sans |
| Visual Studio, Charts & Graphs | `@xyflow/react` `12.12`, `react-resizable-panels` `4.28`, Recharts `2.15`, D3, Dagre, Neo4j Driver |
| Caching | Local bounded Server LRU (`500` entries, O(1) epoch invalidation) + Browser `localStorage` TTL |
| Data & ORM | Drizzle ORM, Neon Serverless PostgreSQL + `pgvector`, MySQL (`mysql2`), Snowflake SDK |
| AI & RAG | Vercel AI SDK `v6`, Gemini `2.5 Flash`, Mixedbread embeddings (`1024`-dim), Groq SDK |
| Auth & Security | Better Auth `1.7.32`, AES-256-GCM credential vault, HMAC-SHA256 URI fingerprinting |
| Testing | Node.js test runner via `tsx --test` |

---

## Getting Started

```bash
# 1. Install dependencies
npm install

# 2. Configure .env (see variables below)

# 3. Development
npm run dev

# 4. Production build & run
npm run build
npm start
```

### Environment Variables (`.env`)

```env
# App database (Neon Postgres with pgvector enabled)
DATABASE_URL=postgresql://user:password@host/db?sslmode=require

# Optional fallback URI for the built-in Demo eCommerce connection
FALLBACK_DATABASE_URL=postgresql://user:password@host/demo_db?sslmode=require

# Authentication
BETTER_AUTH_SECRET=your_random_secret
BETTER_AUTH_URL=http://localhost:3000
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret

# Credential vault (64-char hex key; required in production)
CREDENTIALS_ENCRYPTION_KEY=your_64_char_hex_key

# AI & Hybrid RAG
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
MIXEDBREAD_API_KEY=your_mixedbread_api_key
GROQ_API_KEY=your_groq_api_key

# Optional shared Neo4j instance (connections can also supply their own in /connect)
NEO4J_URI=neo4j+s://your-instance.databases.neo4j.io
NEO4J_USER=neo4j
NEO4J_PASSWORD=your_neo4j_password

# Optional SSRF override for self-hosted production/VPC deployments (default: false)
# Cloud metadata / link-local hosts are always blocked regardless of this setting.
ALLOW_PRIVATE_DB_HOSTS=false
```

---

## Verification & Tests

Run the unit tests, typecheck, and production build:

```bash
# Full unit test suite
npx tsx --test src/lib/intelligence/__tests__/*.test.ts src/lib/security/__tests__/*.test.ts src/lib/cache/__tests__/*.test.ts

# Typecheck & production build
npx tsc --noEmit
npm run build
```

Latest verified results:
- **96/96** unit tests passing across **31 suites** (`21` test files)
- `npx tsc --noEmit` → **`TSC_OK`**
- `npm run build` → **`18/18`** static pages generated cleanly

---

## Changelog / Release Updates

### `v2.1.0` — Workspace RBAC, Security Hardening & Table Combination Builder
- **Added Data Focus & Table Combination Builder**: star priority tables, pick preferred columns/features, add custom focus tags, quick-add verified FKs, and compose custom `INNER`/`LEFT`/`RIGHT` joins mapped to preferred chart/table types in both Stage 2 onboarding (`/connect/dashboard-intent/[connectionId]`) and `/dashboard` AI Dashboard Architect.
- **Migrated to Workspace RBAC** (`workspaces` + `workspace_memberships`): additive migration (`drizzle/0003_phase2_workspaces.sql`), idempotent backfill script (`scripts/backfill-workspaces.ts`), `owner | admin | editor | analyst | viewer` roles, server-side `requireWorkspacePermission()` gating on SQL execution & mutations, **owner-only** connection deletion, and re-enabled Team invites on `/dashboard/team/[connectionId]`. Legacy `workspace_members` rows are never auto-converted.
- **Added Workspace-Scoped Caching**: optional `workspaceId` namespace isolation (`dl:v2:w:<ws>:...`) inside the bounded local LRU cache while preserving backwards compatibility with `dl:v1:` keys.
- **Hardened Security & Zero-Row Privacy**: closed unauthenticated `resolveAuthorizedConnection()` fallback, moved 6 legacy raw-URI helpers out of `"use server"` (`src/lib/db/raw-introspection.ts`), moved `NEXT_PUBLIC_FALLBACK_URI` to server-only `FALLBACK_DATABASE_URL`, added SSRF/metadata host blocking (`assertAllowedDirectConnectionHost()`), recursive `assertNoRowLevelData()`, MySQL `#` comment & read-only hardening, Snowflake bind params, and credential redaction.
- **Improved Resilience & Key-Mismatch Handling**: eliminated `/dashboard` demo-fallback race condition, added single transient retry on `auth.api.getSession()`, and kept metadata pages accessible (with a clear **Reconnect** banner) when a connection's credentials were encrypted with a different key.

### `v2.0.0` — Two-Stage Onboarding, Unified SQL Studio & Local Caching
- **Added Stage 1** (`/connect/review/[connectionId]`): editable AI database understanding, domain/rule/ambiguity review, revision history, and explicit user approval before workspace generation.
- **Added Stage 2** (`/connect/dashboard-intent/[connectionId]`): 6-section analytics intent consultation with AI goal interpreter and live blueprint summary feeding the AI Dashboard Architect.
- **Added Unified SQL Studio** (`/dashboard/visual-studio/[connectionId]`): drag-and-drop FK diagram canvas, unclipped `12px` handles, position-aware diamond join edges, Document Outline, AI Diagram Builder, nested `WHERE` groups, SQL-Only Mode, paginated CSV results, inline **Bar/Line/Area Chart** tab, and click-to-open sidebar drawer.
- **Added Per-Connection Settings** (`/dashboard/settings/[connectionId]`): rename/notes, redacted details, Stage 1/2 quick links, and Danger Zone deletion requiring typed `delete my connection`.
- **Added Local Caching**: bounded per-user, per-connection Server LRU (`500` entries, O(1) epoch invalidation) + browser `localStorage` TTL cache (zero external Redis required).
- **Updated Landing Page** across all 8 sections to reflect the full DataLens AI platform.
- **Cleaned Up Redundant Routes**: removed `/test-db`, `/dashboard/compliance`, `/dashboard/query`, `StudioClient.tsx`, and unused `PricingSection.tsx`; redirected legacy `/dashboard/studio` URLs to `/dashboard/visual-studio`.

---

## License

MIT License
