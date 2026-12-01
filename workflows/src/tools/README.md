# Workflow Tools (`workflows/src/tools`)

## Overview
Deterministic ERP/CRM execution wrapper for dispatching approved agent write actions via the Composio REST API (with a local stub fallback when `COMPOSIO_API_KEY` is unset).

## Interface
- `[composio.ts:ErpWriteRequest]` Interface `{ system: "netsuite" | "sap" | "salesforce"; action: string; payload: Record<string, unknown> }`.
- `[composio.ts:ErpWriteResult]` Interface `{ externalId: string; status: "EXECUTED" }`.
- `[composio.ts:executeComposioWrite]` Async function validating and dispatching an ERP/CRM write action.

## Invariants
- `[composio.ts:executeComposioWrite]` Throws `Error` if `req.system` or `req.action` is falsy, or on any non-2xx Composio API response.
- `[composio.ts:executeComposioWrite]` Enforces a 10,000 ms timeout via `AbortSignal.timeout(10_000)` and defaults endpoint to `[composio.ts:DEFAULT_COMPOSIO_URL]`.
- `[composio.ts:COMPOSIO_API_KEY]` Bypasses network I/O and returns a synthetic `externalId` when `COMPOSIO_API_KEY` is unset.

## Side Effects
- `[composio.ts:executeComposioWrite]` Reads `COMPOSIO_API_KEY` and `COMPOSIO_API_URL`, and performs an outbound HTTP `POST` to Composio when `COMPOSIO_API_KEY` is set.

## Verification
- Run: `npm --prefix workflows test`
