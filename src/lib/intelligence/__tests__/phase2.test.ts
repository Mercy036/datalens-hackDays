import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertNoRowLevelData, extractJsonString } from "../ai";
import {
  buildTableDictionaryPayload,
  filterAndMergeAiDocs,
  renderTableMarkdown,
  type TableDocAiOutput,
} from "../dictionary-core";
import type { RelationshipEdge, TableNode } from "../types";

const sampleTable: TableNode = {
  schema: "public",
  name: "orders",
  type: "table",
  rowCount: 4200,
  comment: "Customer purchase orders",
  businessDescription: null,
  technicalPurpose: null,
  columns: [
    {
      name: "id",
      dataType: "integer",
      nullable: false,
      defaultValue: null,
      ordinalPosition: 1,
      isPrimaryKey: true,
      isForeignKey: false,
      isUnique: true,
      references: null,
      comment: null,
      businessDescription: "Approved order identifier",
      technicalDescription: null,
      semanticType: "identifier",
      exampleUsage: null,
      provenance: "user_confirmed",
      confidence: 1,
      isApproved: true,
    },
    {
      name: "customer_id",
      dataType: "integer",
      nullable: false,
      defaultValue: null,
      ordinalPosition: 2,
      isPrimaryKey: false,
      isForeignKey: true,
      isUnique: false,
      references: { schema: "public", table: "customers", column: "id" },
      comment: null,
      businessDescription: null,
      technicalDescription: null,
      semanticType: null,
      exampleUsage: null,
      provenance: "verified_db",
      confidence: 1,
      isApproved: false,
    },
  ],
  indexes: [
    {
      name: "orders_pkey",
      columns: ["id"],
      isUnique: true,
      isPrimary: true,
      method: "btree",
      definition: null,
    },
  ],
  constraints: [],
  provenance: "verified_db",
  confidence: 1,
  isApproved: false,
};

const sampleRels: RelationshipEdge[] = [
  {
    constraintName: "fk_orders_customer",
    sourceSchema: "public",
    sourceTable: "orders",
    sourceColumn: "customer_id",
    targetSchema: "public",
    targetTable: "customers",
    targetColumn: "id",
    relationType: "one_to_many",
    onDelete: "CASCADE",
    onUpdate: null,
    provenance: "verified_db",
  },
];

describe("Phase 2: Metadata-Only AI & Dictionary Engine", () => {
  it("blocks any row-level payload keys from reaching AI", () => {
    assert.throws(() => assertNoRowLevelData({ table: "users", rows: [{ email: "a@b.com" }] }));
    assert.throws(() => assertNoRowLevelData({ table: "users", sampleRows: [] }));
    assert.doesNotThrow(() => assertNoRowLevelData({ table: "users", columns: [] }));
  });

  it("extracts JSON safely from fenced markdown responses", () => {
    const raw = "Here is the result:\n```json\n{\"businessDescription\":\"Test\",\"technicalPurpose\":\"PK\"}\n```";
    assert.deepEqual(JSON.parse(extractJsonString(raw)), {
      businessDescription: "Test",
      technicalPurpose: "PK",
    });
  });

  it("builds strictly metadata-only dictionary payloads", () => {
    const payload = buildTableDictionaryPayload(sampleTable, sampleRels);
    assert.equal(payload.table, "orders");
    assert.equal(payload.estimatedRowCount, 4200);
    assert.equal("rows" in payload, false);
    assert.equal("sample" in payload, false);
    assert.equal((payload.outgoingRelationships as unknown[]).length, 1);
  });

  it("preserves user-confirmed column docs and drops hallucinated columns", () => {
    const aiOutput: TableDocAiOutput = {
      businessDescription: "Stores customer orders.",
      technicalPurpose: "Transactional fact table.",
      confidence: 0.85,
      provenance: "ai_inferred",
      columns: [
        {
          name: "id",
          businessDescription: "AI trying to overwrite approved description",
          technicalDescription: "PK",
          semanticType: "identifier",
          confidence: 0.9,
          provenance: "ai_inferred",
        },
        {
          name: "customer_id",
          businessDescription: "References the buyer account.",
          technicalDescription: "Foreign key to public.customers.id",
          semanticType: "foreign_key",
          confidence: 0.95,
          provenance: "ai_inferred",
        },
        {
          name: "hallucinated_column",
          businessDescription: "Does not exist!",
          technicalDescription: null,
          semanticType: null,
          confidence: 0.5,
          provenance: "ai_inferred",
        },
      ],
    };

    const merged = filterAndMergeAiDocs(sampleTable, aiOutput);
    assert.equal(merged.updateTable, true);
    assert.equal(merged.columnUpdates.length, 1);
    assert.equal(merged.columnUpdates[0].name, "customer_id");
    assert.equal(merged.columnUpdates[0].businessDescription, "References the buyer account.");
  });

  it("renders authoritative Markdown with provenance tags and no invented columns", () => {
    const md = renderTableMarkdown(sampleTable, sampleRels);
    assert.ok(md.includes("# public.orders"));
    assert.ok(md.includes("Approved order identifier"));
    assert.ok(md.includes("User Confirmed"));
    assert.ok(md.includes("`customer_id` → `public.customers.id`"));
    assert.ok(md.includes("orders_pkey"));
  });
});
