# Summary API Route (`console/app/api/summary`)

## Overview
Next.js Route Handler exposing deterministic executive FinOps metrics from `v_executive_ai_finops_summary` and `ai_gateway_audit_log`.

## Interface
- `[route.ts:GET]` Handles `GET /api/summary`, returning `{ summary: CostCenterSummary[] }`.

## Invariants
- `[route.ts:GET]` Returns HTTP `500` when `DATABASE_URL` is unset or a query error occurs.
- `[route.ts:sharedPool]` Reuses a module-level singleton `pg.Pool` across requests.

## Side Effects
- `[route.ts:GET]` Lazily initializes `sharedPool` from `DATABASE_URL` and executes read-only PostgreSQL queries via `fetchExecutiveSummary`.

## Verification
- Run: `npm --prefix console test`
