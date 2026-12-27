CREATE TABLE "audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"connection_id" text,
	"action" text NOT NULL,
	"status" text DEFAULT 'success' NOT NULL,
	"details" jsonb,
	"duration_ms" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "glossary_terms" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"term" text NOT NULL,
	"definition" text NOT NULL,
	"related_tables" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"provenance" text DEFAULT 'user_confirmed' NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quality_findings" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"rule_code" text NOT NULL,
	"severity" text NOT NULL,
	"schema_name" text DEFAULT 'public' NOT NULL,
	"table_name" text,
	"column_name" text,
	"title" text NOT NULL,
	"evidence" jsonb,
	"remediation" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"detected_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_queries" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"title" text NOT NULL,
	"natural_language" text,
	"sql" text NOT NULL,
	"tags" text,
	"is_favorite" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "schema_scans" (
	"id" text PRIMARY KEY NOT NULL,
	"connection_id" text NOT NULL,
	"version" integer NOT NULL,
	"contract_version" text DEFAULT '1.0.0' NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"snapshot_hash" text NOT NULL,
	"table_count" integer DEFAULT 0 NOT NULL,
	"column_count" integer DEFAULT 0 NOT NULL,
	"relationship_count" integer DEFAULT 0 NOT NULL,
	"diff_summary" jsonb,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"scanned_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "table_indexes" (
	"id" text PRIMARY KEY NOT NULL,
	"entity_id" text NOT NULL,
	"name" text NOT NULL,
	"columns" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_unique" boolean DEFAULT false NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"method" text,
	"definition" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "connections" ADD COLUMN "uri_fingerprint" text;--> statement-breakpoint
ALTER TABLE "connections" ADD COLUMN "last_scanned_at" timestamp;--> statement-breakpoint
ALTER TABLE "connections" ADD COLUMN "last_schema_hash" text;--> statement-breakpoint
ALTER TABLE "connections" ADD COLUMN "latest_scan_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "schema_name" text DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "table_type" text DEFAULT 'table' NOT NULL;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "row_count" integer;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "comment" text;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "business_description" text;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "technical_purpose" text;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "provenance" text DEFAULT 'verified_db' NOT NULL;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "confidence" real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "is_approved" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "schema_hash" text;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "scan_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "entities" ADD COLUMN "last_scanned_at" timestamp;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "is_foreign_key" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "is_unique" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "default_value" text;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "ordinal_position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "comment" text;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "business_description" text;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "technical_description" text;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "semantic_type" text;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "example_usage" text;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "provenance" text DEFAULT 'verified_db' NOT NULL;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "confidence" real DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "fields" ADD COLUMN "is_approved" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "connection_id" text;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "constraint_name" text;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "relation_type" text DEFAULT 'one_to_many' NOT NULL;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "on_delete" text;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "on_update" text;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "provenance" text DEFAULT 'verified_db' NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_terms" ADD CONSTRAINT "glossary_terms_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_terms" ADD CONSTRAINT "glossary_terms_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_findings" ADD CONSTRAINT "quality_findings_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_queries" ADD CONSTRAINT "saved_queries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schema_scans" ADD CONSTRAINT "schema_scans_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_indexes" ADD CONSTRAINT "table_indexes_entity_id_entities_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_audit_logs_conn_created" ON "audit_logs" USING btree ("connection_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_glossary_terms_conn" ON "glossary_terms" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "idx_quality_findings_conn" ON "quality_findings" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "idx_saved_queries_user_conn" ON "saved_queries" USING btree ("user_id","connection_id");--> statement-breakpoint
CREATE INDEX "idx_schema_scans_conn_version" ON "schema_scans" USING btree ("connection_id","version");--> statement-breakpoint
CREATE INDEX "idx_table_indexes_entity" ON "table_indexes" USING btree ("entity_id");--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_entities_conn_schema_name" ON "entities" USING btree ("connection_id","schema_name","name");--> statement-breakpoint
CREATE INDEX "idx_fields_entity_name" ON "fields" USING btree ("entity_id","name");--> statement-breakpoint
CREATE INDEX "idx_relationships_conn" ON "relationships" USING btree ("connection_id");