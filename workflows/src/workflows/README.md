# ERP Write Workflows (`workflows/src/workflows`)

## Overview
Deterministic human-in-the-loop state machine and HTTP server that suspends consequential ERP/CRM write workflows until an explicit `approve` or `reject` signal is received, backed by PostgreSQL or in-memory storage.

## Interface
- `[erp-write.ts:WorkflowState]` Union `"PARSED" | "VALIDATED" | "SUSPENDED_FOR_APPROVAL" | "EXECUTED" | "REJECTED"`.
- `[erp-write.ts:ErpWorkflowRun]` Workflow run state record.
- `[erp-write.ts:WorkflowStore]`, `[erp-write.ts:InMemoryWorkflowStore]`, `[erp-write.ts:PostgresWorkflowStore]` Persistence abstraction and implementations.
- `[erp-write.ts:WorkflowNotFoundError]`, `[erp-write.ts:WorkflowConflictError]` Domain errors for missing or non-suspended runs.
- `[erp-write.ts:ErpWriteWorkflowEngine]` State machine exposing `start(workflowId, request)`, `getRun(workflowId)`, and `signal(workflowId, decision, reason?)`.
- `[erp-write.ts:createWorkflowServer]` Node `http.Server` exposing `GET /health`, `POST /workflows`, and `POST /workflows/:workflowId/signal`.

## Invariants
- `[erp-write.ts:ErpWriteWorkflowEngine.start]` Requires truthy `workflowId`, `request.system`, and `request.action`, and always persists new runs in `"SUSPENDED_FOR_APPROVAL"`.
- `[erp-write.ts:ErpWriteWorkflowEngine.signal]` Rejects missing runs (`WorkflowNotFoundError` / HTTP 404) and non-suspended runs (`WorkflowConflictError` / HTTP 409); executes `executeComposioWrite` only on `"approve"`.
- `[erp-write.ts:createWorkflowServer]` Validates `:workflowId` against `/^[a-zA-Z0-9_-]{1,64}$/` and selects `PostgresWorkflowStore` automatically when `DATABASE_URL` is set.

## Side Effects
- `[erp-write.ts:PostgresWorkflowStore]` Opens a `pg.Pool` and upserts/selects rows in `workflow_runs`.
- `[erp-write.ts:ErpWriteWorkflowEngine.signal]` Triggers external ERP writes via `executeComposioWrite` on approval.
- `[erp-write.ts:PORT]` Binds an HTTP server on `0.0.0.0:${PORT:-4100}` when invoked as the main module.

## Verification
- Run: `npm --prefix workflows test`
