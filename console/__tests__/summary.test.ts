import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchExecutiveSummary } from "../app/api/summary/route.ts";
import { isAuthorizedApprover } from "../app/api/approvals/route.ts";

const TEST_SECRET = "test-jwt-secret";

function makeJwt(payload: Record<string, unknown>, secret = TEST_SECRET): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

describe("Executive Summary & Approvals API", () => {
  it("maps view columns and redacted_types deterministically", async () => {
    const mockClient = {
      query: async (sql: string) => {
        if (sql.includes("v_executive_ai_finops_summary")) {
          return {
            rows: [
              {
                cost_center_code: "CC-AE-FIN",
                department_name: "Finance",
                region: "AE",
                monthly_budget_usd: "1000.00",
                mtd_spend_usd: "250.50",
                budget_utilization_pct: "25.05",
                total_requests: 12,
                pii_redactions_triggered: 3,
                over_budget_blocks: 1,
              },
            ],
          };
        }
        return {
          rows: [
            {
              cost_center_code: "CC-AE-FIN",
              redacted_types: ["GCC_EMIRATES_ID", "EMAIL_ADDRESS"],
            },
          ],
        };
      },
    };

    const summary = await fetchExecutiveSummary(mockClient);
    assert.equal(summary.length, 1);
    assert.equal(summary[0].cost_center_code, "CC-AE-FIN");
    assert.equal(summary[0].mtd_spend_usd, 250.5);
    assert.deepEqual(summary[0].redacted_types, ["GCC_EMIRATES_ID", "EMAIL_ADDRESS"]);
  });

  it("enforces approver role from JWT and fails closed without secret", () => {
    const validToken = makeJwt({ sub: "user-1", role: "finops_approver" });
    const viewerToken = makeJwt({ sub: "user-2", role: "viewer" });

    assert.equal(isAuthorizedApprover(`Bearer ${validToken}`, TEST_SECRET), true);
    assert.equal(isAuthorizedApprover(`Bearer ${viewerToken}`, TEST_SECRET), false);
    assert.equal(isAuthorizedApprover(`Bearer ${validToken}`), false);
    assert.equal(isAuthorizedApprover(null, TEST_SECRET), false);
  });
});
