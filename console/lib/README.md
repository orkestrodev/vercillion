# Console Shared Libraries (`console/lib`)

## Overview
Server-side authentication helpers (JWKS/RS256 via `jose` and HS256 fallback) and deterministic FinOps summary SQL query utilities used by Next.js API routes.

## Interface
- `[auth.ts:extractRoleFromJwt]` Validates HS256 Bearer JWTs with constant-time signature comparison and `exp` checks, returning the `role` claim or `null`.
- `[auth.ts:isAuthorizedApprover]` Checks HS256 JWT role against `ALLOWED_APPROVER_ROLES`.
- `[auth.ts:verifyApproverJwt]` Async verifier supporting `JWT_JWKS_URL` (via `jose.jwtVerify`) with HS256 fallback.
- `[summary.ts:CostCenterSummary]` & `[summary.ts:SummaryQueryClient]` Data contract types for FinOps reporting.
- `[summary.ts:fetchExecutiveSummary]` Queries `v_executive_ai_finops_summary` and MTD distinct redacted entity types.

## Invariants
- `[auth.ts:ALLOWED_APPROVER_ROLES]` Permits only `'finops_approver'`, `'cfo'`, and `'admin'`; fails closed (`false`/`null`) when neither JWKS nor `JWT_SECRET` validates the token.
- `[summary.ts:fetchExecutiveSummary]` Filters out `NULL` `entity_type` values in both SQL and TypeScript and coerces nullish numeric fields to `0`.

## Side Effects
- `[auth.ts:getJwks]` Caches remote JWKS fetchers in module-level `jwksCache` and performs outbound HTTPS requests to `JWT_JWKS_URL`.
- `[summary.ts:fetchExecutiveSummary]` Executes two read-only SQL `SELECT` queries via the injected `SummaryQueryClient`.

## Verification
- Run: `npm --prefix console test`
