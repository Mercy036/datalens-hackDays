export type QueryIntent =
  | "schema_exploration"
  | "table_explanation"
  | "column_explanation"
  | "relationship_discovery"
  | "business_metric"
  | "data_quality"
  | "sql_generation"
  | "query_explanation"
  | "trend_analysis"
  | "dashboard_generation"
  | "impact_analysis";

export type IntentClassification = {
  intent: QueryIntent;
  confidence: number;
  recommendedTools: string[];
  matchedKeywords: string[];
  reasoning: string;
};

const INTENT_RULES: Array<{
  intent: QueryIntent;
  patterns: RegExp[];
  keywords: string[];
  tools: string[];
  reasoning: string;
}> = [
  {
    intent: "impact_analysis",
    patterns: [/\b(drop|remove|delete|rename|alter|break|blast radius|impact|affect)\b/i],
    keywords: ["impact", "remove", "rename", "break", "downstream"],
    tools: ["describe_table", "find_join_path", "search_database_knowledge"],
    reasoning: "Question evaluates downstream consequences of a schema change.",
  },
  {
    intent: "dashboard_generation",
    patterns: [/\b(dashboard|widgets?|kpi cards?|build a board|executive board)\b/i],
    keywords: ["dashboard", "kpi", "charts"],
    tools: ["get_database_overview", "search_database_knowledge"],
    reasoning: "User wants multi-chart dashboard visualization guidance.",
  },
  {
    intent: "data_quality",
    patterns: [/\b(quality|missing primary key|unindexed|duplicate index|pii|sensitive|health score|audit|problem|issue|anti-pattern|orphan)\b/i],
    keywords: ["quality", "missing pk", "unindexed", "pii", "audit"],
    tools: ["get_quality_findings", "get_database_overview"],
    reasoning: "Question requests structural data quality diagnostics.",
  },
  {
    intent: "query_explanation",
    patterns: [/\b(explain|what does|break down)\b.*\b(select|sql|query|join|group by)\b/i],
    keywords: ["explain query", "explain sql"],
    tools: ["validate_sql", "describe_table"],
    reasoning: "User wants an explanation of a SQL query.",
  },
  {
    intent: "sql_generation",
    patterns: [/\b(write|generate|give me|create|draft)\b.*\b(sql|query|select)\b/i, /\b(monthly|weekly|daily|top \d+|group by|average|sum of|count of)\b/i],
    keywords: ["sql", "query", "write", "monthly"],
    tools: ["search_database_knowledge", "find_join_path", "describe_table", "validate_sql"],
    reasoning: "User wants a validated read-only SQL query generated.",
  },
  {
    intent: "relationship_discovery",
    patterns: [/\b(join path|related|reference|foreign key|fk|connected to|relationship|link between|depends on)\b/i],
    keywords: ["relationship", "reference", "join", "foreign key"],
    tools: ["find_join_path", "describe_table", "search_database_knowledge"],
    reasoning: "Question focuses on table relationships or join paths.",
  },
  {
    intent: "business_metric",
    patterns: [/\b(revenue|net sales|churn|arpu|mrr|arr|ltv|cac|conversion|active user|glossary|definition of|metric|kpi|how much did|spend|spent)\b/i],
    keywords: ["revenue", "metric", "definition", "glossary", "spend"],
    tools: ["get_glossary_terms", "search_database_knowledge", "validate_sql"],
    reasoning: "Question involves a business metric or glossary term.",
  },
  {
    intent: "trend_analysis",
    patterns: [/\b(trend|over time|growth|month[- ]over[- ]month|year[- ]over[- ]year|forecast|seasonality)\b/i],
    keywords: ["trend", "over time", "growth"],
    tools: ["search_database_knowledge", "describe_table", "validate_sql"],
    reasoning: "Question explores temporal trends across business tables.",
  },
  {
    intent: "column_explanation",
    patterns: [/\b(column|field|data type|nullable|default value)\b/i],
    keywords: ["column", "field", "type"],
    tools: ["describe_table", "search_database_knowledge"],
    reasoning: "Question asks about specific column semantics or constraints.",
  },
  {
    intent: "table_explanation",
    patterns: [/\b(what does the .* table|explain the .* table|describe .*table|structure of)\b/i],
    keywords: ["describe table", "structure"],
    tools: ["describe_table", "search_database_knowledge"],
    reasoning: "Question requests details on a specific table.",
  },
  {
    intent: "schema_exploration",
    patterns: [/\b(architecture|overview|all tables|list tables|what tables|entire database|summary|schemas?)\b/i],
    keywords: ["overview", "architecture", "tables", "schemas"],
    tools: ["get_database_overview", "search_database_knowledge"],
    reasoning: "Question explores overall database structure.",
  },
];

/**
 * Lightweight, deterministic intent classifier that steers the chat assistant
 * toward the minimum necessary tools and relevant schema context.
 */
export function classifyQueryIntent(query: string): IntentClassification {
  const trimmed = query.trim();
  if (!trimmed) {
    return {
      intent: "schema_exploration",
      confidence: 0.4,
      recommendedTools: ["get_database_overview"],
      matchedKeywords: [],
      reasoning: "Empty query defaults to schema overview.",
    };
  }

  for (const rule of INTENT_RULES) {
    const matched = rule.patterns.some((p) => p.test(trimmed));
    if (matched) {
      const lower = trimmed.toLowerCase();
      const matchedKeywords = rule.keywords.filter((k) => lower.includes(k));
      return {
        intent: rule.intent,
        confidence: matchedKeywords.length >= 2 ? 0.92 : 0.8,
        recommendedTools: rule.tools,
        matchedKeywords,
        reasoning: rule.reasoning,
      };
    }
  }

  return {
    intent: "schema_exploration",
    confidence: 0.55,
    recommendedTools: ["search_database_knowledge", "get_database_overview"],
    matchedKeywords: [],
    reasoning: "General database question routed to hybrid knowledge search.",
  };
}
