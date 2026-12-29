import { sql } from "drizzle-orm";
import { db } from "@/src/db";

let rbacSchemaEnsured = false;

/**
 * Ensures the RBAC columns and `connection_roles` table exist in the app DB
 * (idempotent, runs at most once per server process).
 */
export async function ensureRbacSchema(): Promise<void> {
  if (rbacSchemaEnsured) return;
  try {
    await db.execute(sql`ALTER TABLE "connections" ADD COLUMN IF NOT EXISTS "rbac_enabled" boolean DEFAULT false NOT NULL`);
    await db.execute(sql`ALTER TABLE "connections" ADD COLUMN IF NOT EXISTS "join_secret_hash" text`);
    await db.execute(sql`ALTER TABLE "connections" ADD COLUMN IF NOT EXISTS "join_secret_encrypted" text`);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS "connection_roles" (
        "id" text PRIMARY KEY NOT NULL,
        "connection_id" text NOT NULL REFERENCES "connections"("id") ON DELETE CASCADE,
        "name" text NOT NULL,
        "allowed_features" jsonb DEFAULT '[]'::jsonb NOT NULL,
        "sort_order" integer DEFAULT 0 NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
      )
    `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS "idx_connection_roles_conn" ON "connection_roles" ("connection_id")`);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS "connection_departments" (
        "id" text PRIMARY KEY NOT NULL,
        "connection_id" text NOT NULL REFERENCES "connections"("id") ON DELETE CASCADE,
        "name" text NOT NULL,
        "description" text,
        "allowed_features" jsonb,
        "sort_order" integer DEFAULT 0 NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL,
        "updated_at" timestamp DEFAULT now() NOT NULL
      )
    `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS "idx_connection_departments_conn" ON "connection_departments" ("connection_id")`);
    await db.execute(sql`ALTER TABLE "workspace_members" ADD COLUMN IF NOT EXISTS "role_id" text REFERENCES "connection_roles"("id") ON DELETE SET NULL`);
    await db.execute(sql`ALTER TABLE "workspace_members" ADD COLUMN IF NOT EXISTS "role_name" text`);
    await db.execute(sql`ALTER TABLE "workspace_members" ADD COLUMN IF NOT EXISTS "department" text`);
    await db.execute(sql`ALTER TABLE "workspace_members" ADD COLUMN IF NOT EXISTS "user_id" text REFERENCES "user"("id") ON DELETE SET NULL`);
    await db.execute(sql`ALTER TABLE "workspace_members" ADD COLUMN IF NOT EXISTS "joined_at" timestamp`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS "idx_workspace_members_user" ON "workspace_members" ("user_id")`);
    await db.execute(sql`ALTER TABLE "ai_dashboards" ADD COLUMN IF NOT EXISTS "is_custom_group" boolean DEFAULT false NOT NULL`);
    await db.execute(sql`ALTER TABLE "ai_dashboards" ADD COLUMN IF NOT EXISTS "group_name" text`);
    await db.execute(sql`ALTER TABLE "ai_dashboards" ADD COLUMN IF NOT EXISTS "assigned_tables" jsonb DEFAULT '[]'::jsonb NOT NULL`);
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS "custom_dashboard_members" (
        "id" text PRIMARY KEY NOT NULL,
        "connection_id" text NOT NULL,
        "dashboard_id" text NOT NULL REFERENCES "ai_dashboards"("id") ON DELETE CASCADE,
        "member_id" text NOT NULL REFERENCES "workspace_members"("id") ON DELETE CASCADE,
        "created_at" timestamp DEFAULT now() NOT NULL,
        CONSTRAINT "unique_custom_dashboard_member" UNIQUE ("dashboard_id", "member_id")
      )
    `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS "idx_custom_dash_members_conn" ON "custom_dashboard_members" ("connection_id")`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS "idx_custom_dash_members_dash" ON "custom_dashboard_members" ("dashboard_id")`);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS "idx_custom_dash_members_member" ON "custom_dashboard_members" ("member_id")`);
    rbacSchemaEnsured = true;
  } catch (err) {
    console.warn("[RBAC] ensureRbacSchema warning:", err);
  }
}
