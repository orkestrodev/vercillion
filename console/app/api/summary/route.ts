import { NextResponse } from "next/server.js";

export interface CostCenterSummary {
  cost_center_code: string;
  department_name: string;
  region: string;
  monthly_budget_usd: number;
  mtd_spend_usd: number;
  budget_utilization_pct: number;
  total_requests: number;
  pii_redactions_triggered: number;
  over_budget_blocks: number;
  redacted_types: string[];
}

export interface SummaryQueryClient {
  query: (sql: string) => Promise<{ rows: Record<string, unknown>[] }>;
}

export async function fetchExecutiveSummary(
  client: SummaryQueryClient
): Promise<CostCenterSummary[]> {
  const summaryResult = await client.query(`
    SELECT
      cost_center_code,
      department_name,
      region,
      monthly_budget_usd,
      mtd_spend_usd,
      budget_utilization_pct,
      total_requests,
      pii_redactions_triggered,
      over_budget_blocks
    FROM v_executive_ai_finops_summary
    ORDER BY cost_center_code ASC;
  `);

  const typesResult = await client.query(`
    SELECT
      department_code AS cost_center_code,
      ARRAY_AGG(DISTINCT elem->>'entity_type') FILTER (WHERE elem->>'entity_type' IS NOT NULL) AS redacted_types
    FROM ai_gateway_audit_log,
         jsonb_array_elements(pii_entities_redacted) AS elem
    WHERE request_timestamp >= date_trunc('month', NOW())
    GROUP BY department_code;
  `);

  const typesByCostCenter = new Map<string, string[]>();
  for (const row of typesResult.rows) {
    const code = String(row.cost_center_code ?? "");
    const types = Array.isArray(row.redacted_types)
      ? row.redacted_types.filter((t): t is string => t !== null && t !== undefined).map(String)
      : [];
    typesByCostCenter.set(code, types);
  }

  return summaryResult.rows.map((row) => {
    const code = String(row.cost_center_code ?? "");
    return {
      cost_center_code: code,
      department_name: String(row.department_name ?? ""),
      region: String(row.region ?? ""),
      monthly_budget_usd: Number(row.monthly_budget_usd ?? 0),
      mtd_spend_usd: Number(row.mtd_spend_usd ?? 0),
      budget_utilization_pct: Number(row.budget_utilization_pct ?? 0),
      total_requests: Number(row.total_requests ?? 0),
      pii_redactions_triggered: Number(row.pii_redactions_triggered ?? 0),
      over_budget_blocks: Number(row.over_budget_blocks ?? 0),
      redacted_types: typesByCostCenter.get(code) ?? [],
    };
  });
}

let sharedPool: import("pg").Pool | null = null;

export async function GET(): Promise<NextResponse> {
  const dsn = process.env.DATABASE_URL;
  if (!dsn) {
    return NextResponse.json(
      { error: "DATABASE_URL is not configured" },
      { status: 500 }
    );
  }

  if (!sharedPool) {
    const { Pool } = await import("pg");
    sharedPool = new Pool({ connectionString: dsn });
  }

  try {
    const data = await fetchExecutiveSummary(sharedPool);
    return NextResponse.json({ summary: data });
  } catch (err) {
    return NextResponse.json(
      { error: `Failed to query FinOps summary: ${String(err)}` },
      { status: 500 }
    );
  }
}
