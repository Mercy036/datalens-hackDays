ALTER TABLE "connections" ADD COLUMN IF NOT EXISTS "rbac_enabled" boolean DEFAULT false NOT NULL;
ALTER TABLE "connections" ADD COLUMN IF NOT EXISTS "join_secret_hash" text;
ALTER TABLE "connections" ADD COLUMN IF NOT EXISTS "join_secret_encrypted" text;

CREATE TABLE IF NOT EXISTS "connection_roles" (
  "id" text PRIMARY KEY NOT NULL,
  "connection_id" text NOT NULL REFERENCES "connections"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "allowed_features" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_connection_roles_conn" ON "connection_roles" ("connection_id");

ALTER TABLE "workspace_members" ADD COLUMN IF NOT EXISTS "role_id" text REFERENCES "connection_roles"("id") ON DELETE SET NULL;
ALTER TABLE "workspace_members" ADD COLUMN IF NOT EXISTS "role_name" text;
ALTER TABLE "workspace_members" ADD COLUMN IF NOT EXISTS "user_id" text REFERENCES "user"("id") ON DELETE SET NULL;
ALTER TABLE "workspace_members" ADD COLUMN IF NOT EXISTS "joined_at" timestamp;

CREATE INDEX IF NOT EXISTS "idx_workspace_members_user" ON "workspace_members" ("user_id");
