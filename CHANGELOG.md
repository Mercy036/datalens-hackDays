# Changelog

All notable changes to **DataLens AI** are documented in this file.

## [v2.3.0] — 2026-12-29

### Added
- **Floating Green AI Dashboard Architect** (`AiDashboardWorkspace.tsx`): moved the inline architect header card into a bottom-right emerald launcher button with spring-animated panel expansion, auto-focused prompt box, `Esc`/backdrop dismiss, active focus count badge, and embedded `Tables & Combinations` builder.
- **Global Navigation Progress & Instant Skeletons**: added `src/components/ui/navigation-progress.tsx` (top emerald progress bar + delayed `Loading page…` pill), `useLinkStatus()` inline pending spinners on sidebar links, and `src/app/dashboard/loading.tsx` + `src/app/connect/loading.tsx`.
- **Persistent Dashboard Layout** (`src/app/dashboard/layout.tsx`): keeps the sidebar mounted across `/dashboard/*` navigations (preserving scroll position, `localStorage`-backed `collapsed` state, and loaded connections) with `InsideDashboardShellContext` passthrough and automatic `drawerOnly`/`fullWidth` on Visual SQL Studio.
- **Drag-and-Drop Department RBAC Board** (`DepartmentRbacBoard.tsx`): added custom department permission board (Accounting, Finance, Legal, and core departments) inside `/dashboard/team/[connectionId]`.
- **SSE Onboarding Streaming Pipeline**: added `/api/connect/scan-stream`, `/api/connect/generate-stream`, `src/lib/intelligence/onboarding-stream.ts` (preserving `formatSafeDatabaseError()` and idempotent glossary/metric upserts), `OnboardingProgressCard.tsx`, and animated **detail-level hover previews** in Step 3 (`DashboardIntentPanel.tsx`).
- **Filter Engine Regression Tests**: added 3 tests in `src/lib/intelligence/__tests__/dashboard-agent.test.ts` covering 3-part alias resolution, runtime auto-binding, `WHERE ... OR ...` precedence, subquery `WHERE` isolation, and `search` `ILIKE`.

### Fixed
- **Dashboard Global Filters (New & Saved Sessions)**:
  - Fixed `applyWidgetFilters()` silently dropping 3-part `schema.table.column` refs and failing on aliased `JOIN` tables via `extractFromTableAliases()`.
  - Added `bindFiltersToWidgets()` after AI dashboard generation and runtime `filterSpecs` auto-binding for already-saved dashboards.
  - Added top-level (depth-0, quote/comment-aware) SQL clause scanning so subqueries aren't polluted and `WHERE ... OR ...` precedence is preserved.
  - Switched `type === "search"` filters to case-insensitive substring matching (`ILIKE` / `LOWER LIKE`), validated column existence in `add_dashboard_filter`, and added `250ms` typing debounce.

### Verification
- `115/115` unit tests passing across `36` suites (`22` test files)
- `npx tsc --noEmit` → `TSC_EXIT=0`
- `npm run build` → **`20/20`** static pages generated cleanly

---

## [v2.2.0] — 2026-12-29

### Added
- **Confidence Explanations in Onboarding Step 2**: deterministic `explainTableConfidence()` and `explainColumnConfidence()` helpers in `src/lib/intelligence/understanding-core.ts` explain why a table or column has lower confidence directly inside `AiUnderstandingPanel.tsx`.
- **Department-Wise RBAC in Onboarding Step 3**: `DepartmentAccessRuleSchema`, `defaultAccessRuleForDepartment()`, and `syncDepartmentRbacWithAudience()` in `src/lib/intelligence/dashboard-intent.ts`, synced live with selected audiences in `DashboardIntentPanel.tsx`.
- **Custom Stage-Based RBAC & Join Keys**: added `drizzle/0003_rbac_stages_and_join_keys.sql`, `src/actions/rbac.ts`, `src/components/dashboard/RbacStageBuilder.tsx`, and `src/lib/security/rbac-schema.ts` for custom roles (`Member`, `Manager`, `Admin` defaults), sidebar feature permissions, and join secrets/codes, alongside a redesigned `/dashboard/team/[connectionId]`.
- **Hosted Multi-Table Excel / CSV Connector**: added `src/lib/connectors/excel-csv.ts` and enhanced `src/actions/excelImport.ts` with multi-sheet `.xlsx`/`.csv` import, PK & cross-file FK inference (`one_to_many` detection), and strict `ds_*` schema SQL isolation.
- **Live Scan & Generation Progress Polling**: added `/api/connect/progress` and `src/lib/intelligence/connect-progress.ts` to stream real-time step progress across `/connect`, Stage 1 approval, and Stage 2 generation.
- **Safe Database Error Formatting**: added `formatSafeDatabaseError()` in `src/lib/intelligence/privacy-guard.ts` to extract Postgres `cause.message` + SQLSTATE code, strip Drizzle `params:` payloads (such as 1024-dim embedding arrays), and redact secrets.
- **Dashboard Layout Previews**: live visual layout previews in `DashboardIntentPanel.tsx`.
- **Regression Tests**: added `src/lib/intelligence/__tests__/retrieval-hardening.test.ts` (7 tests covering duplicate glossary dedup, slug disambiguation, provenance priority, chunking, `params:` stripping, and credential redaction).

### Changed
- **Unified Onboarding Shell & 4-Step Rail**: fixed missing Step 3 in the walkthrough rail (`1. Connect → 2. Review & Enrich → 3. Dashboard Intent → 4. Generate`) and unified Step 2 (`AiUnderstandingPanel.tsx`) to match Step 3's `A–G` horizontal pill tabs + `2/3` editor / `1/3` sticky Live Review Summary layout.
- **Source-Scoped `/connect` Inputs**: scoped input fields strictly to the currently selected source type (`Cloud SQL`, `Local SQL`, `.sql` DDL, `Excel / CSV`).
- **Visual SQL Studio & Lineage**: refined Visual SQL Studio AI bar and Lineage Explorer connection loading.
- **Idempotent `pgvector` RAG Indexing**: lowered `KNOWLEDGE_INSERT_CHUNK_SIZE` from `50` to `10` for compact Neon HTTP payloads, switched `indexKnowledgeForConnection()` and `reindexTableKnowledge()` to `.onConflictDoUpdate()`, and added pre-insert 1024-dim vector validation.

### Fixed
- **Fixed `knowledge_embeddings` Unique Constraint Failures (`23505`)**: `approveAndGenerateWorkspaceAction()` now upserts `glossary_terms` (by normalized `term`) and `metrics` (by normalized `name`) instead of duplicating rows on re-approval; `buildKnowledgeDocuments()` deduplicates colliding IDs via `deduplicateKnowledgeDocuments()` and disambiguates distinct glossary terms sharing a slug.
- **Prevented Raw Embedding Vector Leaks in UI Error Cards**: replaced raw `err.message` surfacing in `understanding.ts`, `rag.ts`, and `chat.ts` with `formatSafeDatabaseError()`, and added `min-w-0 break-words` to generation step details in `AiUnderstandingPanel.tsx`.
- **Settings Recovery**: fixed local demo fallback and stale connection auto-recovery in `/dashboard/settings` and `/dashboard/settings/[connectionId]`.

### Verification
- `111/111` unit tests passing across `36` suites (`22` test files)
- `npx tsc --noEmit` → `TSC_EXIT=0`
- `npm run build` → `19/19` static pages generated cleanly

---

## [v2.1.0] — 2026-12-28

### Added
- **Data Focus & Table Combination Builder** (`TableCombinationBuilder.tsx`): priority tables, preferred columns/features, custom focus tags, quick-add verified FKs, and custom `INNER`/`LEFT`/`RIGHT` joins mapped to preferred chart/table types in Stage 2 onboarding and `/dashboard`.
- **Workspace RBAC** (`workspaces` + `workspace_memberships`): additive migration `drizzle/0003_phase2_workspaces.sql`, idempotent backfill `scripts/backfill-workspaces.ts`, `owner | admin | editor | analyst | viewer` roles, server-side `requireWorkspacePermission()` gating, owner-only connection deletion, and re-enabled team invites.
- **Workspace-Scoped Caching**: optional `workspaceId` namespace isolation (`dl:v2:w:<ws>:...`) inside the bounded local LRU cache.

### Security & Reliability
- Closed unauthenticated `resolveAuthorizedConnection()` fallback and moved 6 legacy raw-URI helpers out of `"use server"` (`src/lib/db/raw-introspection.ts`).
- Moved `NEXT_PUBLIC_FALLBACK_URI` to server-only `FALLBACK_DATABASE_URL`.
- Added SSRF/metadata host blocking (`assertAllowedDirectConnectionHost()`), recursive `assertNoRowLevelData()`, MySQL `#` comment & read-only hardening, Snowflake bind parameters, and credential redaction.
- Eliminated `/dashboard` demo-fallback race condition, added single transient retry on `auth.api.getSession()`, and preserved metadata access with a **Reconnect** banner when encryption keys mismatch.

---

## [v2.0.0] — 2026-12-28

### Added
- **Stage 1 Onboarding** (`/connect/review/[connectionId]`): editable AI database understanding, domain/rule/ambiguity review, revision history, and explicit user approval.
- **Stage 2 Onboarding** (`/connect/dashboard-intent/[connectionId]`): guided analytics intent consultation with AI goal interpreter and live blueprint summary.
- **Unified SQL Studio** (`/dashboard/visual-studio/[connectionId]`): drag-and-drop FK diagram canvas, `12px` handles, diamond join edges, Document Outline, AI Diagram Builder, nested `WHERE` groups, SQL-Only Mode, CSV export, inline Recharts chart tab, and click-to-open sidebar drawer.
- **Per-Connection Settings** (`/dashboard/settings/[connectionId]`): rename/notes, redacted details, Stage 1/2 quick links, and Danger Zone deletion requiring typed `delete my connection`.
- **Local Caching**: bounded per-user, per-connection Server LRU (`500` entries, O(1) epoch invalidation) + browser `localStorage` TTL cache.
- **Updated Landing Page** and removed redundant routes (`/test-db`, `/dashboard/compliance`, `/dashboard/query`, `StudioClient.tsx`, unused `PricingSection.tsx`).
