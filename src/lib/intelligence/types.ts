import { z } from "zod";

export const SCHEMA_CONTRACT_VERSION = "1.0.0" as const;

export const DbDialectSchema = z.enum(["postgres", "mysql", "snowflake"]);
export type DbDialect = z.infer<typeof DbDialectSchema>;

export const ProvenanceSchema = z.enum([
  "verified_db",
  "ai_inferred",
  "user_confirmed",
  "unknown",
]);
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const TableTypeSchema = z.enum([
  "table",
  "view",
  "materialized_view",
  "unknown",
]);
export type TableType = z.infer<typeof TableTypeSchema>;

export const RelationTypeSchema = z.enum([
  "one_to_one",
  "one_to_many",
  "many_to_one",
  "many_to_many",
  "polymorphic",
]);
export type RelationType = z.infer<typeof RelationTypeSchema>;

export const ConstraintTypeSchema = z.enum([
  "PRIMARY KEY",
  "FOREIGN KEY",
  "UNIQUE",
  "CHECK",
]);
export type ConstraintType = z.infer<typeof ConstraintTypeSchema>;

export const ColumnNodeSchema = z.object({
  name: z.string().min(1),
  dataType: z.string().min(1),
  nullable: z.boolean(),
  defaultValue: z.string().nullable().default(null),
  ordinalPosition: z.number().int().nonnegative(),
  isPrimaryKey: z.boolean().default(false),
  isForeignKey: z.boolean().default(false),
  isUnique: z.boolean().default(false),
  references: z
    .object({
      schema: z.string(),
      table: z.string(),
      column: z.string(),
    })
    .nullable()
    .default(null),
  comment: z.string().nullable().default(null),
  businessDescription: z.string().nullable().default(null),
  technicalDescription: z.string().nullable().default(null),
  semanticType: z.string().nullable().default(null),
  exampleUsage: z.string().nullable().default(null),
  provenance: ProvenanceSchema.default("verified_db"),
  confidence: z.number().min(0).max(1).default(1),
  isApproved: z.boolean().default(false),
});
export type ColumnNode = z.infer<typeof ColumnNodeSchema>;

export const IndexNodeSchema = z.object({
  name: z.string().min(1),
  columns: z.array(z.string()),
  isUnique: z.boolean().default(false),
  isPrimary: z.boolean().default(false),
  method: z.string().nullable().default(null),
  definition: z.string().nullable().default(null),
});
export type IndexNode = z.infer<typeof IndexNodeSchema>;

export const ConstraintNodeSchema = z.object({
  name: z.string().min(1),
  type: ConstraintTypeSchema,
  columns: z.array(z.string()),
  referencedSchema: z.string().nullable().default(null),
  referencedTable: z.string().nullable().default(null),
  referencedColumns: z.array(z.string()).default([]),
  onDelete: z.string().nullable().default(null),
  onUpdate: z.string().nullable().default(null),
  expression: z.string().nullable().default(null),
});
export type ConstraintNode = z.infer<typeof ConstraintNodeSchema>;

export const TableNodeSchema = z.object({
  schema: z.string().min(1),
  name: z.string().min(1),
  type: TableTypeSchema.default("table"),
  rowCount: z.number().int().nonnegative().nullable().default(null),
  comment: z.string().nullable().default(null),
  businessDescription: z.string().nullable().default(null),
  technicalPurpose: z.string().nullable().default(null),
  columns: z.array(ColumnNodeSchema),
  indexes: z.array(IndexNodeSchema).default([]),
  constraints: z.array(ConstraintNodeSchema).default([]),
  provenance: ProvenanceSchema.default("verified_db"),
  confidence: z.number().min(0).max(1).default(1),
  isApproved: z.boolean().default(false),
  schemaHash: z.string().optional(),
});
export type TableNode = z.infer<typeof TableNodeSchema>;

export const RelationshipEdgeSchema = z.object({
  constraintName: z.string().nullable().default(null),
  sourceSchema: z.string().min(1),
  sourceTable: z.string().min(1),
  sourceColumn: z.string().min(1),
  targetSchema: z.string().min(1),
  targetTable: z.string().min(1),
  targetColumn: z.string().min(1),
  relationType: RelationTypeSchema.default("one_to_many"),
  onDelete: z.string().nullable().default(null),
  onUpdate: z.string().nullable().default(null),
  provenance: ProvenanceSchema.default("verified_db"),
});
export type RelationshipEdge = z.infer<typeof RelationshipEdgeSchema>;

export const SchemaNodeSchema = z.object({
  name: z.string().min(1),
  comment: z.string().nullable().default(null),
  tableCount: z.number().int().nonnegative(),
});
export type SchemaNode = z.infer<typeof SchemaNodeSchema>;

export const DatabaseSnapshotSchema = z.object({
  contractVersion: z.literal(SCHEMA_CONTRACT_VERSION),
  connectionId: z.string().min(1),
  dialect: DbDialectSchema,
  databaseName: z.string().nullable().default(null),
  scannedAt: z.string(),
  scanDurationMs: z.number().nonnegative().default(0),
  snapshotHash: z.string(),
  schemas: z.array(SchemaNodeSchema),
  tables: z.array(TableNodeSchema),
  relationships: z.array(RelationshipEdgeSchema),
  stats: z.object({
    schemaCount: z.number().int().nonnegative(),
    tableCount: z.number().int().nonnegative(),
    viewCount: z.number().int().nonnegative(),
    columnCount: z.number().int().nonnegative(),
    relationshipCount: z.number().int().nonnegative(),
    indexCount: z.number().int().nonnegative(),
    totalEstimatedRows: z.number().int().nonnegative(),
  }),
});
export type DatabaseSnapshot = z.infer<typeof DatabaseSnapshotSchema>;

export type ColumnDiff = {
  name: string;
  changes: {
    field: "dataType" | "nullable" | "defaultValue" | "isPrimaryKey" | "isForeignKey" | "isUnique" | "comment";
    before: string | boolean | null;
    after: string | boolean | null;
  }[];
};

export type TableDiff = {
  key: string; // `${schema}.${name}`
  schema: string;
  name: string;
  addedColumns: string[];
  removedColumns: string[];
  modifiedColumns: ColumnDiff[];
  indexesChanged: boolean;
  constraintsChanged: boolean;
  commentChanged: boolean;
};

export type SchemaDiff = {
  hasChanges: boolean;
  previousHash: string | null;
  nextHash: string;
  addedTables: string[];
  removedTables: string[];
  modifiedTables: TableDiff[];
  addedRelationships: RelationshipEdge[];
  removedRelationships: RelationshipEdge[];
};

export type ScanResult =
  | { success: true; snapshot: DatabaseSnapshot }
  | { success: false; error: string };

export function tableKey(schema: string, name: string): string {
  return `${schema}.${name}`;
}

export function relationshipKey(rel: RelationshipEdge): string {
  return `${rel.sourceSchema}.${rel.sourceTable}.${rel.sourceColumn}->${rel.targetSchema}.${rel.targetTable}.${rel.targetColumn}`;
}
