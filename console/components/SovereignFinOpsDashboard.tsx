"use client";

import React, { useEffect, useState } from "react";
import type { CostCenterSummary } from "@/app/api/summary/route";

export function SovereignFinOpsDashboard() {
  const [rows, setRows] = useState<CostCenterSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/summary")
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Summary API returned HTTP ${res.status}`);
        }
        return res.json();
      })
      .then((data) => {
        if (data.error) {
          setError(data.error);
        } else {
          setRows(data.summary ?? []);
        }
      })
      .catch((err) => setError(String(err)));
  }, []);

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", maxWidth: "1100px", margin: "0 auto" }}>
      <header style={{ marginBottom: "2rem" }}>
        <h1 style={{ fontSize: "1.75rem", fontWeight: 700 }}>Sovereign AI FinOps Control Plane</h1>
        <p style={{ color: "#555" }}>
          Deterministic cost-center utilization, PII redaction telemetry, and human-in-the-loop approvals.
        </p>
      </header>

      {error && (
        <div role="alert" style={{ padding: "1rem", background: "#fee2e2", color: "#991b1b", borderRadius: "6px", marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      <section>
        <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
          <thead>
            <tr style={{ borderBottom: "2px solid #e5e7eb" }}>
              <th style={{ padding: "0.75rem" }}>Cost Center</th>
              <th style={{ padding: "0.75rem" }}>Region</th>
              <th style={{ padding: "0.75rem" }}>MTD Spend (USD)</th>
              <th style={{ padding: "0.75rem" }}>Utilization</th>
              <th style={{ padding: "0.75rem" }}>PII Redactions</th>
              <th style={{ padding: "0.75rem" }}>Over-Budget Blocks</th>
              <th style={{ padding: "0.75rem" }}>Redacted Types</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.cost_center_code} style={{ borderBottom: "1px solid #e5e7eb" }}>
                <td style={{ padding: "0.75rem", fontWeight: 600 }}>{r.cost_center_code}</td>
                <td style={{ padding: "0.75rem" }}>{r.region}</td>
                <td style={{ padding: "0.75rem" }}>${r.mtd_spend_usd.toFixed(2)} / ${r.monthly_budget_usd.toFixed(2)}</td>
                <td style={{ padding: "0.75rem" }}>{r.budget_utilization_pct.toFixed(1)}%</td>
                <td style={{ padding: "0.75rem" }}>{r.pii_redactions_triggered}</td>
                <td style={{ padding: "0.75rem" }}>{r.over_budget_blocks}</td>
                <td style={{ padding: "0.75rem" }}>{r.redacted_types.join(", ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
