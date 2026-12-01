# Approvals API Route (`console/app/api/approvals`)

## Overview
Next.js Route Handler enforcing approver JWT RBAC and forwarding validated human-in-the-loop approval or rejection signals to the `workflows` service.

## Interface
- `[route.ts:POST]` Handles `POST /api/approvals` accepting `{ workflowId, decision, reason? }` and `Authorization: Bearer <jwt>`.

## Invariants
- `[route.ts:POST]` Returns HTTP `403` unless `verifyApproverJwt` succeeds.
- `[route.ts:WORKFLOW_ID_RE]` Enforces `workflowId` matching `/^[a-zA-Z0-9_-]{1,64}$/` and `decision` in `('approve' | 'reject')` (HTTP `400` otherwise).
- `[route.ts:POST]` Returns HTTP `502` if the upstream `workflows` service returns non-OK.

## Side Effects
- `[route.ts:POST]` Sends outbound HTTP `POST` to `${WORKFLOWS_URL}/workflows/${encodeURIComponent(workflowId)}/signal`.

## Verification
- Run: `npm --prefix console test`
