import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server.js";

export interface ApprovalPayload {
  workflowId: string;
  decision: "approve" | "reject";
  reason?: string;
}

const ALLOWED_APPROVER_ROLES = new Set(["finops_approver", "cfo", "admin"]);
const WORKFLOW_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export function extractRoleFromJwt(authHeader: string | null, secret?: string): string | null {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }

  const signingSecret = secret ?? process.env.JWT_SECRET;
  if (!signingSecret) {
    return null;
  }

  const expectedSig = createHmac("sha256", signingSecret)
    .update(`${parts[0]}.${parts[1]}`)
    .digest("base64url");
  const a = Buffer.from(parts[2]);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const payloadJson = Buffer.from(parts[1], "base64url").toString("utf-8");
    const claims = JSON.parse(payloadJson) as Record<string, unknown>;
    if (typeof claims.exp === "number" && claims.exp * 1000 < Date.now()) {
      return null;
    }
    return typeof claims.role === "string" ? claims.role : null;
  } catch {
    return null;
  }
}

export function isAuthorizedApprover(authHeader: string | null, secret?: string): boolean {
  const role = extractRoleFromJwt(authHeader, secret);
  return role !== null && ALLOWED_APPROVER_ROLES.has(role);
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const authHeader = req.headers.get("authorization");
  if (!isAuthorizedApprover(authHeader)) {
    return NextResponse.json(
      { error: "Forbidden: valid approver JWT role required" },
      { status: 403 }
    );
  }

  let body: ApprovalPayload;
  try {
    body = (await req.json()) as ApprovalPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  if (
    !body.workflowId ||
    !WORKFLOW_ID_RE.test(body.workflowId) ||
    (body.decision !== "approve" && body.decision !== "reject")
  ) {
    return NextResponse.json(
      { error: "Valid workflowId and decision ('approve' | 'reject') are required" },
      { status: 400 }
    );
  }

  const workflowsUrl = process.env.WORKFLOWS_URL ?? "http://workflows:4100";
  const resp = await fetch(
    `${workflowsUrl}/workflows/${encodeURIComponent(body.workflowId)}/signal`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision: body.decision, reason: body.reason ?? "" }),
    }
  );

  if (!resp.ok) {
    return NextResponse.json(
      { error: `Workflow signal failed with status ${resp.status}` },
      { status: 502 }
    );
  }

  const result = await resp.json();
  return NextResponse.json({ status: "ok", result });
}
