-- Phase 2: Additive Workspace Schema (Zero-downtime, nullable workspace_id on connections)
-- NOTE: Legacy per-connection table is intentionally NOT read, modified, or migrated.

CREATE TABLE IF NOT EXISTS "workspaces" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "is_personal" boolean DEFAULT false NOT NULL,
  "created_by" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "idx_workspaces_created_by" ON "workspaces" ("created_by");

CREATE TABLE IF NOT EXISTS "workspace_memberships" (
  "id" text PRIMARY KEY NOT NULL,
  "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "role" text DEFAULT 'viewer' NOT NULL,
  "invited_by" text REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "unique_workspace_membership" UNIQUE ("workspace_id", "user_id")
);
CREATE INDEX IF NOT EXISTS "idx_workspace_memberships_workspace" ON "workspace_memberships" ("workspace_id");
CREATE INDEX IF NOT EXISTS "idx_workspace_memberships_user" ON "workspace_memberships" ("user_id");

ALTER TABLE "connections"
  ADD COLUMN IF NOT EXISTS "workspace_id" text REFERENCES "workspaces"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "idx_connections_workspace" ON "connections" ("workspace_id");

-- ROLLBACK (run manually only if reverting Phase 2):
-- DROP INDEX IF EXISTS "idx_connections_workspace";
-- ALTER TABLE "connections" DROP COLUMN IF EXISTS "workspace_id";
-- DROP TABLE IF EXISTS "workspace_memberships";
-- DROP TABLE IF EXISTS "workspaces";
