import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildChatAgentSystemPrompt } from "../chat-agent-prompt";
import { CHAT_AGENT_TOOL_NAMES } from "../chat-agent-prompt";

describe("Chatting Agent: Zero-Row Privacy & Tool Contract", () => {
  it("enforces zero-row privacy instructions in system prompt", () => {
    const prompt = buildChatAgentSystemPrompt({
      name: "Production Analytics",
      dialect: "postgres",
      isDemo: false,
    });
    assert.ok(prompt.includes("ZERO-ROW PRIVACY MODE"));
    assert.ok(prompt.includes("validate_sql_query"));
    assert.ok(prompt.includes("postgres"));
  });

  it("exposes only safe metadata-oriented tools (no file-write or SQL execution tools)", () => {
    const names = [...CHAT_AGENT_TOOL_NAMES];
    assert.ok(names.includes("get_database_overview"));
    assert.ok(names.includes("search_database_knowledge"));
    assert.ok(names.includes("describe_table"));
    assert.ok(names.includes("find_join_path"));
    assert.ok(names.includes("analyze_schema_quality"));
    assert.ok(names.includes("validate_sql_query"));
    assert.ok(names.includes("save_glossary_term"));
    assert.ok(!names.some((n) => n.toLowerCase().includes("writeapi")));
    assert.ok(!names.some((n) => n.toLowerCase().includes("execute")));
    assert.ok(!names.some((n) => n.toLowerCase().includes("delete")));
  });
});
