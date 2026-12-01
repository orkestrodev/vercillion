import { NextRequest, NextResponse } from "next/server.js";
import { verifyApproverJwt } from "../../../lib/auth.ts";

interface ApprovalPayload {
  workflowId: string;
  decision: "approve" | "reject";
  reason?: string;
}

const WORKFLOW_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export async function POST(req: NextRequest): Promise<NextResponse> {
  const authHeader = req.headers.get("authorization");
  if (!(await verifyApproverJwt(authHeader))) {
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
