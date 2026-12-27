# DataLens AI

![DataLens AI](public/landingpage.png)

**Zero-Row Privacy Database Intelligence Platform.**  
Connect any local or cloud SQL database (`PostgreSQL`, `MySQL`, `Snowflake`) and turn its structural metadata into an auto-built **AI Dashboard**, **Data Dictionary**, **ER & Lineage Graph**, **Hybrid RAG Chat Agent**, **Text-to-SQL Studio**, and **Data Quality Audit** — without exposing raw row-level data to any AI provider.

```text
Database → Schema Scan (Metadata Only) → Canonical Data Dictionary
        → Knowledge Graph + pgvector Index → AI Dashboard & Chat → Safe Text-to-SQL
```

---

## Core Capabilities

### 1. Hybrid Local & Cloud Multi-Database SaaS (`/connect`)
- Connect **local databases** (`localhost`, `127.0.0.1`, Docker, LAN — SSL auto-disabled) and **cloud databases** (Neon, Supabase, RDS, Snowflake — SSL auto-enabled).
- Two input modes: **Host & Credentials** (host, port, database, username, password with show/hide toggle & automatic URI encoding) or **Paste Connection URI**.
- **Duplicate detection popup**: if a database is already scanned in your account (matched via HMAC-SHA256 `uriFingerprint`), choose:
  - **Continue** — jump straight to the existing workspace.
  - **Refresh** — sync schema changes, graph, quality audit, and `pgvector` index while keeping existing AI docs.
  - **Rescan** — full rescan including AI Data Dictionary regeneration (preserves user-approved edits).
- **Optional BYO Neo4j**: supply your own Neo4j URI/credentials per connection, or let DataLens automatically provision an isolated database/namespace.
- **Global Active DB switcher** in the compact floating sidebar keeps every workspace view synchronized.

### 2. Zero-Row Privacy AI Dashboard (`/dashboard`)
- First-page **AI Dashboard Architect** powered by **12 dedicated tools** (`get_data_dictionary`, `validate_widget_sql`, `add_dashboard_filter`, plus 9 chart tools: `kpi`, `bar`, `line`, `area`, `pie`, `scatter`, `radar`, `composed`, `table`).
- **Unrestricted insight generation**: automatically builds sectioned insights across **Key Metrics**, **Trends & Time Series**, **Distributions & Breakdowns**, **Relationships & Correlations** (cross-table FK `INNER JOIN` rankings, scatter plots, radar profiles), and **Record Snapshots** (PII columns excluded).
- **Prompt box** to generate & save custom dashboards on demand with starter chips, **global parameterized filters** (`$1`/`$2` for Postgres, `?` for MySQL/Snowflake), and a **Rebuild All** button.
- **Per-chart "Ask this Chart" Q&A**: sends only the chart's SQL blueprint, source table metadata, and TypeScript-computed aggregate stats (`min`, `max`, `sum`, `avg`, `trendDirection`, `trendPct`, `pointCount`) — never raw rows.
- **Batched pooled execution**: `executeDashboardWidgetsBatchAction()` authenticates once and executes all chart queries concurrently over a single pooled DB connection (read-only transaction, `statement_timeout`, row limit) straight from your database to your browser.

### 3. Automated Data Dictionary & Documentation Portal
- Clean 3-column reading experience for table-level and column-level metadata, distinguishing verified DB facts, AI-inferred descriptions, and user-confirmed edits.
- Preserves manually approved descriptions across schema rescans.
- Fullscreen Reference Manual portal (`/dashboard/tables/[id]/document`) plus Markdown, JSON, and dark-themed PDF exports.

### 4. Streaming Zero-Row Privacy Chat Agent (`/dashboard/chat/[connectionId]`)
- Powered by Vercel AI SDK v6 + **Gemini 2.5 Flash** with **Hybrid RAG** backed by **PostgreSQL `pgvector`** (`knowledge_embeddings` with 1024-dim HNSW cosine index + BM25 + Reciprocal Rank Fusion + relationship expansion).
- Automatic **intent classification** (`intent-core.ts`) across 11 intents steers the agent toward the minimum necessary tools, and **glossary term/synonym matching** injects approved business definitions & SQL formulas per turn.
- Answers schema architecture, FK join path, quality finding, and validated SQL questions using metadata-only tools — refuses requests for raw row values by design.

### 5. Semantic Intelligence Center & Business Glossary
- **Semantic Intelligence Center** (`/dashboard/intelligence/[connectionId]`): deterministic, evidence-backed table entity categories (`transaction`, `master`, `lookup`, `junction`, `event`, `audit`, `configuration`, `identity`, `financial`), automatic business domain grouping, column semantic & sensitivity classification (`pii` / `sensitive`), **Documentation Review Queue** (persisted **Approve / Edit / Reject**), and coverage gap tracking.
- **Business Glossary & Metric Center** (`/dashboard/glossary/[connectionId]`): full CRUD for business terms, synonyms, mapped tables/columns, approved SQL metric formulas, owners, and draft/approved status — automatically propagated into `pgvector` and resolved during chat queries without silently conflating distinct terms.

### 6. Schema Change Center, MCP Integrations & Governance
- **Schema Change Center** (`/dashboard/changes/[connectionId]`): immutable versioned `schema_scans` timeline with color-coded structural diffs (added, modified, removed/potentially breaking) and direct links to affected tables.
- **MCP & Integrations Center** (`/dashboard/integrations/[connectionId]`): honest live provider configuration status (zero secret values exposed), copyable `.cursor/mcp.json` configuration, MCP tool catalog, and external provider privacy policy.
- **Text-to-SQL Studio** (`/dashboard/studio/[connectionId]`): natural language → validated read-only SQL → safe execution → interactive charts.
- **Data Quality Audit** (`/dashboard/quality/[connectionId]`): deterministic structural checks (missing PKs, unindexed FKs, duplicate indexes, naming inconsistencies, potential PII) with Health Score & Grade.
- **Lineage & ER Explorer** (`/dashboard/lineage/[connectionId]`): interactive relationship graph and Neo4j-backed dependency views.
- **Playground** (`/dashboard/playground/[connectionId]`) & **Impact Simulator** (`/dashboard/impact/[connectionId]`): simulate schema changes and preview downstream blast radius before modifying tables.
- **Query Runner** (`/dashboard/query`): direct read-only SQL execution with dialect-safe identifier quoting and row caps.

---

## How Zero-Row Privacy Works

Raw database rows are **never** sent to Gemini, Groq, Mixedbread, or `pgvector`. This invariant is enforced server-side by `assertNoRowLevelData()`:

| Surface | What the AI Sees | Where Raw Rows Go |
|---------|------------------|-------------------|
| **Data Dictionary & Chat** | Schemas, tables, views, columns, types, PK/FK, indexes, comments, estimated row counts, quality findings, approved docs | Never fetched |
| **AI Dashboard Builder** | Data Dictionary metadata only (writes validated SQL blueprints) | Executed server-side → sent straight to your browser |
| **Ask this Chart (Q&A)** | Chart SQL + source table metadata + local aggregate stats (`min`/`max`/`avg`/`sum`/`trend %`/`count`) | Stay in server memory / browser only |

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| Framework | Next.js `16.5.3` (App Router + Turbopack), React `19.3.1`, TypeScript `5` |
| Styling | Tailwind CSS `v4`, Radix UI / shadcn/ui, Framer Motion, Albert Sans |
| Charts & Graphs | Recharts `2.15`, `@xyflow/react`, D3, Dagre, Neo4j Driver |
| Data & ORM | Drizzle ORM, Neon Serverless PostgreSQL + **`pgvector`**, MySQL (`mysql2`), Snowflake SDK |
| AI & RAG | Vercel AI SDK `v6`, Gemini `2.5 Flash` (`@ai-sdk/google`), Mixedbread embeddings (`1024`-dim), Groq SDK |
| Auth & Security | Better Auth `1.7.32`, AES-256-GCM credential vault, HMAC-SHA256 URI fingerprinting |
| Exports | `react-markdown`, `remark-gfm`, Puppeteer / Chromium |
| Testing | Node.js test runner via `tsx --test` |

---

## Routes

| Route | Purpose |
|-------|---------|
| `/` | Landing page |
| `/connect` | Hybrid local/cloud DB onboarding + already-scanned popup |
| `/dashboard` | AI Dashboard (default) & Workspace overview |
| `/dashboard/intelligence/[connectionId]` | Semantic Intelligence Center (domains, entities, review queue, coverage) |
| `/dashboard/glossary/[connectionId]` | Business Glossary & SQL Metric Center |
| `/dashboard/tables/[id]` | Schema explorer & 3-column AI Data Dictionary |
| `/dashboard/tables/[id]/document` | Fullscreen Reference Manual portal |
| `/dashboard/chat/[connectionId]` | Streaming Zero-Row Privacy Chat Agent |
| `/dashboard/studio/[connectionId]` | Text-to-SQL Studio |
| `/dashboard/lineage/[connectionId]` | Interactive ER & lineage graph |
| `/dashboard/quality/[connectionId]` | Deterministic quality audit & health score |
| `/dashboard/changes/[connectionId]` | Schema Change Center (versioned snapshots & diffs) |
| `/dashboard/playground/[connectionId]` | Schema simulation sandbox |
| `/dashboard/impact/[connectionId]` | Downstream impact simulator |
| `/dashboard/query` | Direct read-only SQL runner |
| `/dashboard/integrations/[connectionId]` | MCP & Integrations Center + privacy boundary |
| `/api/chat-agent` | Streaming AI Chat Agent endpoint |
| `/api/auth/[...all]` | Better Auth handler |

---

## Getting Started

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Create `.env` in the repository root:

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

# Credential vault (64-char hex key recommended; required in production)
CREDENTIALS_ENCRYPTION_KEY=your_64_char_hex_key

# AI & Hybrid RAG
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
MIXEDBREAD_API_KEY=your_mixedbread_api_key
GROQ_API_KEY=your_groq_api_key

# Optional shared Neo4j instance (connections can also supply their own URI in /connect)
NEO4J_URI=neo4j+s://your-instance.databases.neo4j.io
NEO4J_USER=neo4j
NEO4J_PASSWORD=your_neo4j_password
```

### 3. Run in development or production

```bash
# Development
npm run dev

# Production (recommended for realistic navigation speed)
npm run build
npm start
```

Open [http://localhost:3000](http://localhost:3000).

---

## Verification & Tests

Run the unit test suite (49/49 passing across 16 suites — covers canonical contracts, credential encryption, SQL safety, metadata-only dictionary engine, Hybrid RAG/BM25/RRF, quality audit, chat agent tool contract, dashboard stats/filters/builder, semantic classification, glossary matching, intent classification, privacy guard/small-group suppression, hybrid network detection, and URI builder):

```bash
npx tsx --test \
  src/lib/intelligence/__tests__/phase1.test.ts \
  src/lib/intelligence/__tests__/phase2.test.ts \
  src/lib/intelligence/__tests__/phase3.test.ts \
  src/lib/intelligence/__tests__/phase4_5.test.ts \
  src/lib/intelligence/__tests__/chat-agent.test.ts \
  src/lib/intelligence/__tests__/dashboard-agent.test.ts \
  src/lib/intelligence/__tests__/semantic-evolution.test.ts \
  src/lib/security/__tests__/network.test.ts \
  src/lib/security/__tests__/uri-builder.test.ts
```

Typecheck and build:

```bash
npx tsc --noEmit
npm run build
```

---

## VS Code / Cursor MCP Integration

Use DataLens AI directly inside **Cursor**, **VS Code**, or compatible MCP clients:

```bash
cd vscode-extension/mcp-server
npm install && npm run build
```

Copy `.cursor/mcp.json.example` to `.cursor/mcp.json` and set `DATALENS_DATABASE_URL`. See [vscode/README.md](vscode/README.md) for client setup details.

---

## Security Highlights

- **AES-256-GCM encryption** for stored database and Neo4j credentials (`enc:v1:` format).
- **HMAC-SHA256 URI fingerprinting** for duplicate connection detection without comparing plaintext credentials.
- **Connection isolation** via `resolveAuthorizedConnection()` on every server action — database URIs are never sent to the browser.
- **Read-only SQL enforcement** with AST/keyword blocking, dialect-safe identifier quoting, `SET LOCAL statement_timeout`, parameterized filters, and row limits.
- **Strict Zero-Row Privacy** enforced by `assertNoRowLevelData()`, `redactSecretsFromText()`, and deterministic `suppressSmallGroups()` small-group suppression *(explicitly not formal differential privacy)* in `src/lib/intelligence/privacy-guard.ts`.
- **No permanent raw row storage**.

---

## License

MIT License
