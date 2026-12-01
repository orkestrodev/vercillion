import { createHmac, timingSafeEqual } from "node:crypto";

const ALLOWED_APPROVER_ROLES = new Set(["finops_approver", "cfo", "admin"]);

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
