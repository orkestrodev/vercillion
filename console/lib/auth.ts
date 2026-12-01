import { createHmac, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";

const ALLOWED_APPROVER_ROLES = new Set(["finops_approver", "cfo", "admin"]);

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function getJwks(url: string) {
  let jwks = jwksCache.get(url);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(url));
    jwksCache.set(url, jwks);
  }
  return jwks;
}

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

export async function verifyApproverJwt(
  authHeader: string | null,
  options?: { jwksUrl?: string; issuer?: string; audience?: string; secret?: string }
): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return false;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const jwksUrl = options?.jwksUrl ?? process.env.JWT_JWKS_URL;

  if (jwksUrl) {
    try {
      const { payload } = await jwtVerify(token, getJwks(jwksUrl), {
        issuer: options?.issuer ?? process.env.JWT_ISSUER ?? undefined,
        audience: options?.audience ?? process.env.JWT_AUDIENCE ?? undefined,
      });
      const role = typeof payload.role === "string" ? payload.role : null;
      return role !== null && ALLOWED_APPROVER_ROLES.has(role);
    } catch {
      // Fall through to HS256 only if explicit secret is configured
    }
  }

  return isAuthorizedApprover(authHeader, options?.secret);
}
