"use client";

import React, { useEffect, useState } from "react";
import type { CostCenterSummary } from "../lib/summary";

export function SovereignFinOpsDashboard() {
  const [rows, setRows] = useState<CostCenterSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [workflowId, setWorkflowId] = useState("wf-erp-001");
  const [bearerToken, setBearerToken] = useState("");
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [approvalStatus, setApprovalStatus] = useState<string | null>(null);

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

  async function handleDecision(decision: "approve" | "reject") {
    setApprovalStatus(null);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (bearerToken.trim()) {
        headers.Authorization = `Bearer ${bearerToken.trim()}`;
      }
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers,
        body: JSON.stringify({ workflowId, decision }),
      });
      const data = await res.json();
      setApprovalStatus(res.ok ? `Workflow ${workflowId}: ${decision}d` : `Error: ${data.error}`);
    } catch (err) {
      setApprovalStatus(`Error: ${String(err)}`);
    }
  }

  async function handleVoiceParse() {
    if (!voiceTranscript.trim()) return;
    setApprovalStatus(null);
    try {
      const res = await fetch("/api/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: voiceTranscript }),
      });
      const data = await res.json();
      setApprovalStatus(res.ok ? `Voice intent parsed: ${JSON.stringify(data.data)}` : `Voice error: ${data.error}`);
    } catch (err) {
      setApprovalStatus(`Voice error: ${String(err)}`);
    }
  }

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

      <section style={{ marginBottom: "2rem" }}>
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

      <section style={{ padding: "1.25rem", border: "1px solid #e5e7eb", borderRadius: "8px" }}>
        <h2 style={{ fontSize: "1.25rem", fontWeight: 600, marginBottom: "0.75rem" }}>
          Human-in-the-Loop ERP/CRM Approvals
        </h2>
        <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.75rem" }}>
          <input
            aria-label="Workflow ID"
            placeholder="Workflow ID"
            value={workflowId}
            onChange={(e) => setWorkflowId(e.target.value)}
            style={{ padding: "0.5rem", border: "1px solid #d1d5db", borderRadius: "4px" }}
          />
          <input
            aria-label="Approver JWT"
            type="password"
            placeholder="Approver Bearer JWT"
            value={bearerToken}
            onChange={(e) => setBearerToken(e.target.value)}
            style={{ padding: "0.5rem", border: "1px solid #d1d5db", borderRadius: "4px", minWidth: "220px" }}
          />
          <button
            type="button"
            onClick={() => handleDecision("approve")}
            style={{ padding: "0.5rem 1rem", background: "#16a34a", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer" }}
          >
            Approve
          </button>
          <button
            type="button"
            onClick={() => handleDecision("reject")}
            style={{ padding: "0.5rem 1rem", background: "#dc2626", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer" }}
          >
            Reject
          </button>
        </div>
        <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
          <input
            aria-label="Voice Command Transcript"
            placeholder="Voice command (e.g. Approve workflow wf-erp-001)"
            value={voiceTranscript}
            onChange={(e) => setVoiceTranscript(e.target.value)}
            style={{ padding: "0.5rem", border: "1px solid #d1d5db", borderRadius: "4px", flex: 1 }}
          />
          <button
            type="button"
            onClick={handleVoiceParse}
            style={{ padding: "0.5rem 1rem", background: "#2563eb", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer" }}
          >
            Parse Voice Command
          </button>
        </div>
        {approvalStatus && <p style={{ marginTop: "0.75rem", color: "#374151" }}>{approvalStatus}</p>}
      </section>
    </main>
  );
}
