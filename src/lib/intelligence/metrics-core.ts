export type MetricRecordLike = {
  id: string;
  name: string;
  definition: string;
  formulaSql: string;
  sourceTables: string[];
  sourceColumns: string[];
  dependsOnMetricIds: string[];
  status: string;
};

export type MetricDependencyReport = {
  circularPairs: Array<[string, string]>;
  duplicateFormulas: Array<{ formula: string; metricNames: string[] }>;
  affectedByTable: (tableName: string) => MetricRecordLike[];
  affectedByColumn: (tableName: string, columnName: string) => MetricRecordLike[];
};

/**
 * Deterministic Metric Registry dependency analyzer.
 * Detects circular dependencies, duplicate SQL formulas (without assuming distinct
 * business terms are equivalent), and column/table change blast radius.
 */
export function analyzeMetricDependencies(metrics: MetricRecordLike[]): MetricDependencyReport {
  const byId = new Map(metrics.map((m) => [m.id, m]));
  const circularPairs: Array<[string, string]> = [];
  const seenPairs = new Set<string>();

  // DFS cycle detection
  const visit = (id: string, stack: string[]) => {
    const m = byId.get(id);
    if (!m) return;
    for (const depId of m.dependsOnMetricIds ?? []) {
      const idx = stack.indexOf(depId);
      if (idx >= 0) {
        const pairKey = [id, depId].sort().join("<->");
        if (!seenPairs.has(pairKey)) {
          seenPairs.add(pairKey);
          circularPairs.push([m.name, byId.get(depId)?.name ?? depId]);
        }
        continue;
      }
      if (byId.has(depId)) {
        visit(depId, [...stack, depId]);
      }
    }
  };

  for (const m of metrics) {
    visit(m.id, [m.id]);
  }

  // Normalized formula collision check (surfaces duplicates for explicit human review)
  const formulaMap = new Map<string, string[]>();
  for (const m of metrics) {
    const norm = m.formulaSql.trim().replace(/\s+/g, " ").toLowerCase();
    if (!norm) continue;
    const list = formulaMap.get(norm) ?? [];
    list.push(m.name);
    formulaMap.set(norm, list);
  }
  const duplicateFormulas = Array.from(formulaMap.entries())
    .filter(([, names]) => names.length >= 2)
    .map(([formula, metricNames]) => ({ formula, metricNames }));

  const affectedByTable = (tableName: string) => {
    const lower = tableName.toLowerCase();
    const short = lower.includes(".") ? lower.split(".").pop()! : lower;
    return metrics.filter(
      (m) =>
        (m.sourceTables ?? []).some((t) => {
          const tl = t.toLowerCase();
          return tl === lower || tl === short || tl.endsWith(`.${short}`);
        }) || m.formulaSql.toLowerCase().includes(short)
    );
  };

  const affectedByColumn = (tableName: string, columnName: string) => {
    const colLower = columnName.toLowerCase();
    const tblShort = tableName.toLowerCase().split(".").pop()!;
    return metrics.filter((m) => {
      const colMatch = (m.sourceColumns ?? []).some((c) => {
        const cl = c.toLowerCase();
        return cl === `${tblShort}.${colLower}` || cl === colLower;
      });
      return colMatch || (affectedByTable(tableName).includes(m) && new RegExp(`\\b${colLower}\\b`, "i").test(m.formulaSql));
    });
  };

  return {
    circularPairs,
    duplicateFormulas,
    affectedByTable,
    affectedByColumn,
  };
}
