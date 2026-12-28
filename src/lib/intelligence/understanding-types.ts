import { z } from "zod";

export const UnderstandingSectionKeySchema = z.enum([
  "overview",
  "tables",
  "relationships",
  "metrics",
  "rules",
  "ambiguities",
  "context",
]);
export type UnderstandingSectionKey = z.infer<typeof UnderstandingSectionKeySchema>;

export const UnderstandingColumnSchema = z.object({
  name: z.string(),
  dataType: z.string(),
  nullable: z.boolean().default(true),
  isPrimaryKey: z.boolean().default(false),
  isForeignKey: z.boolean().default(false),
  businessMeaning: z.string().default(""),
  semanticType: z.string().default("general"),
  sensitivity: z.enum(["none", "internal", "pii", "sensitive"]).default("none"),
  customNotes: z.string().default(""),
  confidence: z.number().min(0).max(1).default(0.6),
  verified: z.boolean().default(false),
});
export type UnderstandingColumn = z.infer<typeof UnderstandingColumnSchema>;

export const UnderstandingTableSchema = z.object({
  key: z.string(), // schema.table
  schema: z.string(),
  name: z.string(),
  domain: z.string().default("General"),
  category: z.string().default("general"),
  purpose: z.string().default(""),
  notes: z.string().default(""),
  rowCount: z.number().nullable().default(null),
  confidence: z.number().min(0).max(1).default(0.6),
  verified: z.boolean().default(false),
  evidence: z.array(z.string()).default([]),
  columns: z.array(UnderstandingColumnSchema).default([]),
});
export type UnderstandingTable = z.infer<typeof UnderstandingTableSchema>;

export const UnderstandingRelationshipSchema = z.object({
  id: z.string(),
  sourceTable: z.string(),
  sourceColumn: z.string(),
  targetTable: z.string(),
  targetColumn: z.string(),
  relationType: z.string().default("many_to_one"),
  meaning: z.string().default(""),
  source: z.enum(["verified_db", "ai_inferred", "user_added"]).default("verified_db"),
  confidence: z.number().min(0).max(1).default(1),
  verified: z.boolean().default(false),
});
export type UnderstandingRelationship = z.infer<typeof UnderstandingRelationshipSchema>;

export const UnderstandingMetricSchema = z.object({
  id: z.string(),
  name: z.string(),
  definition: z.string(),
  formulaSql: z.string(),
  sourceTables: z.array(z.string()).default([]),
  unit: z.string().default(""),
  confidence: z.number().min(0).max(1).default(0.7),
  verified: z.boolean().default(false),
  included: z.boolean().default(true),
});
export type UnderstandingMetric = z.infer<typeof UnderstandingMetricSchema>;

export const UnderstandingRuleSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  relatedTables: z.array(z.string()).default([]),
  confidence: z.number().min(0).max(1).default(0.65),
  verified: z.boolean().default(false),
});
export type UnderstandingRule = z.infer<typeof UnderstandingRuleSchema>;

export const UnderstandingAmbiguitySchema = z.object({
  id: z.string(),
  target: z.string(), // e.g. "orders.status" or "salary.to_date"
  question: z.string(),
  reason: z.string().default(""),
  answer: z.string().default(""),
  status: z.enum(["open", "answered", "skipped"]).default("open"),
});
export type UnderstandingAmbiguity = z.infer<typeof UnderstandingAmbiguitySchema>;

export const AdditionalContextSchema = z.object({
  organizationDescription: z.string().default(""),
  industry: z.string().default(""),
  terminology: z
    .array(
      z.object({
        id: z.string(),
        term: z.string(),
        definition: z.string(),
        synonyms: z.array(z.string()).default([]),
      })
    )
    .default([]),
  abbreviations: z.string().default(""),
  calculationRules: z.string().default(""),
  operationalWorkflows: z.string().default(""),
  referenceMaterial: z.string().default(""),
});
export type AdditionalContext = z.infer<typeof AdditionalContextSchema>;

export const DatabaseUnderstandingSchema = z.object({
  overview: z.object({
    summary: z.string().default(""),
    businessDomain: z.string().default("General"),
    likelyUseCase: z.string().default(""),
    confidence: z.number().min(0).max(1).default(0.6),
    verified: z.boolean().default(false),
  }),
  tables: z.array(UnderstandingTableSchema).default([]),
  relationships: z.array(UnderstandingRelationshipSchema).default([]),
  metrics: z.array(UnderstandingMetricSchema).default([]),
  rules: z.array(UnderstandingRuleSchema).default([]),
  ambiguities: z.array(UnderstandingAmbiguitySchema).default([]),
  additionalContext: AdditionalContextSchema.default({
    organizationDescription: "",
    industry: "",
    terminology: [],
    abbreviations: "",
    calculationRules: "",
    operationalWorkflows: "",
    referenceMaterial: "",
  }),
  approvedSections: z.array(UnderstandingSectionKeySchema).default([]),
});
export type DatabaseUnderstanding = z.infer<typeof DatabaseUnderstandingSchema>;

export type UnderstandingRevision = {
  at: string;
  section: string;
  note: string;
};

export type UnderstandingSessionDTO = {
  id: string;
  connectionId: string;
  connectionName: string;
  dialect: string;
  environment: string;
  status: "draft" | "approved";
  aiDraft: DatabaseUnderstanding;
  userDraft: DatabaseUnderstanding;
  revisions: UnderstandingRevision[];
  updatedAt: string;
  approvedAt: string | null;
};
