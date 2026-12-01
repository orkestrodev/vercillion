import { NextResponse } from "next/server.js";
import { fetchExecutiveSummary } from "../../../lib/summary.ts";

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
