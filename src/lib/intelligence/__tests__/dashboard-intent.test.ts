import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildDashboardPromptFromIntent,
  buildFocusPromptSection,
  DashboardFocusSelectionSchema,
  DashboardIntentConfigSchema,
  deriveContextualIntentSuggestions,
  syncDepartmentRbacWithAudience,
} from "../dashboard-intent";
import { DatabaseUnderstandingSchema } from "../understanding-types";

const hrUnderstanding = DatabaseUnderstandingSchema.parse({
  overview: {
    summary: "Employee compensation and department tracking database",
    businessDomain: "HR & Employees",
    likelyUseCase: "Compensation analytics",
    confidence: 0.9,
    verified: true,
  },
  tables: [
    {
      key: "employees.employee",
      schema: "employees",
      name: "employee",
      domain: "HR",
      category: "master",
      purpose: "Employees",
      columns: [
        { name: "id", dataType: "int", isPrimaryKey: true, businessMeaning: "ID" },
        { name: "hire_date", dataType: "date", businessMeaning: "Hire date" },
      ],
    },
    {
      key: "employees.salary",
      schema: "employees",
      name: "salary",
      domain: "HR",
      category: "transaction",
      purpose: "Salaries",
      columns: [
        { name: "amount", dataType: "numeric", businessMeaning: "Salary amount" },
        { name: "from_date", dataType: "date", businessMeaning: "Start date" },
      ],
    },
    {
      key: "employees.department",
      schema: "employees",
      name: "department",
      domain: "HR",
      category: "master",
      purpose: "Departments",
      columns: [{ name: "name", dataType: "varchar", businessMeaning: "Department name" }],
    },
  ],
  metrics: [
    {
      id: "m1",
      name: "Total Active Salary",
      definition: "Current compensation total",
      formulaSql: "SELECT SUM(amount) FROM employees.salary WHERE to_date = '9999-01-01'",
      sourceTables: ["employees.salary"],
      unit: "currency",
      included: true,
      verified: true,
    },
  ],
  ambiguities: [
    {
      id: "a1",
      target: "salary.to_date",
      question: "How are active salaries identified?",
      answer: "to_date = '9999-01-01'",
      status: "answered",
    },
  ],
});

describe("Stage 2: Dashboard Intent & Context Engine", () => {
  it("derives HR-specific objectives, dimensions, and prompt suggestions", () => {
    const sug = deriveContextualIntentSuggestions(hrUnderstanding);
    assert.ok(sug.suggestedObjectives.some((o) => o.toLowerCase().includes("employee")));
    assert.ok(sug.suggestedDimensions.includes("Departments"));
    assert.ok(sug.examplePrompt.toLowerCase().includes("salary"));
    assert.deepEqual(sug.suggestedMetrics, ["Total Active Salary"]);
  });

  it("merges Stage 1 understanding + Stage 2 intent into a grounded prompt", () => {
    const intent = DashboardIntentConfigSchema.parse({
      objectives: ["Employee and departmental performance"],
      plainEnglishGoal: "Compare active salary by department",
      audience: ["CEO / Executive management"],
      detailLevel: "executive",
      chartCountPreset: "compact",
      autoCharts: false,
      visualizationTypes: ["kpi", "bar"],
      dimensions: ["Departments"],
      timeRange: "12m",
    });

    const prompt = buildDashboardPromptFromIntent(hrUnderstanding, intent);
    assert.ok(prompt.includes("STAGE 1 — APPROVED DATABASE UNDERSTANDING"));
    assert.ok(prompt.includes("Total Active Salary"));
    assert.ok(prompt.includes("9999-01-01"));
    assert.ok(prompt.includes("4-6 widgets"));
    assert.ok(prompt.includes("Compare active salary by department"));
  });

  it("supports priority tables, preferred fields, tags, and explicit table combinations (backwards-compatible)", () => {
    // Old saved intent without new fields parses cleanly
    const legacy = DashboardIntentConfigSchema.parse({ objectives: ["Revenue"] });
    assert.deepEqual(legacy.preferredTables, []);
    assert.deepEqual(legacy.preferredColumns, []);
    assert.deepEqual(legacy.customTags, []);
    assert.deepEqual(legacy.tableCombinations, []);

    const focus = DashboardFocusSelectionSchema.parse({
      preferredTables: ["salary", "department"],
      preferredColumns: ["salary.amount", "department.name"],
      customTags: ["compensation", "active"],
      tableCombinations: [
        {
          id: "c1",
          label: "Salary Spend by Department",
          leftTable: "salary",
          leftColumn: "employee_id",
          joinType: "INNER",
          rightTable: "department",
          rightColumn: "id",
          extraColumns: ["salary.amount", "department.name"],
          chartType: "bar",
          tags: ["executive", "budget"],
          note: "Compare total active salary across departments",
          isVerifiedFk: false,
        },
        {
          id: "c2",
          label: "Employee Salaries",
          leftTable: "salary",
          leftColumn: "employee_id",
          joinType: "LEFT",
          rightTable: "employee",
          rightColumn: "id",
          chartType: "table",
          isVerifiedFk: true,
        },
      ],
    });

    const section = buildFocusPromptSection(focus);
    assert.ok(section.includes("salary, department"));
    assert.ok(section.includes("salary.amount, department.name"));
    assert.ok(section.includes("compensation, active"));
    assert.ok(section.includes("Salary Spend by Department"));
    assert.ok(section.includes("User-defined join"));
    assert.ok(section.includes("Verified FK"));
    assert.ok(section.includes("Preferred chart: bar"));
    assert.ok(section.includes("Preferred chart: table"));
    assert.ok(section.includes("#executive".replace("#", "")));

    const merged = buildDashboardPromptFromIntent(
      hrUnderstanding,
      DashboardIntentConfigSchema.parse({ ...legacy, ...focus })
    );
    assert.ok(merged.includes("DATA FOCUS & TABLE COMBINATIONS"));
  });

  it("syncs department-wise RBAC rules cleanly with selected audiences and preserves edits", () => {
    const initial = syncDepartmentRbacWithAudience(
      ["CEO / Executive management", "Finance team", "General employees"],
      "Legal",
      []
    );
    assert.equal(initial.length, 4);
    assert.equal(initial.find((r) => r.department === "CEO / Executive management")?.role, "admin");
    assert.equal(initial.find((r) => r.department === "Finance team")?.role, "editor");
    assert.equal(initial.find((r) => r.department === "General employees")?.role, "viewer");

    // Preserve manual edits when another department is added/removed
    const customized = initial.map((r) =>
      r.department === "Finance team"
        ? { ...r, role: "analyst" as const, canExecuteSql: true, allowedEmails: ["cfo@acme.com"] }
        : r
    );
    const updated = syncDepartmentRbacWithAudience(
      ["Finance team", "Data analysts"],
      "",
      customized
    );
    assert.equal(updated.length, 2);
    const fin = updated.find((r) => r.department === "Finance team");
    assert.equal(fin?.role, "analyst");
    assert.equal(fin?.canExecuteSql, true);
    assert.deepEqual(fin?.allowedEmails, ["cfo@acme.com"]);

    const prompt = buildDashboardPromptFromIntent(
      hrUnderstanding,
      DashboardIntentConfigSchema.parse({
        audience: ["Finance team", "Data analysts"],
        departmentRbac: updated,
      })
    );
    assert.ok(prompt.includes("Department-Wise Access (RBAC)"));
    assert.ok(prompt.includes("Finance team: role=analyst"));
  });
});
