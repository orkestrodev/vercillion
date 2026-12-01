## sovereign-ai-gateway.md

- **Missing Features (`console/components/SovereignFinOpsDashboard.tsx`, `console/package.json`)**: The design specifies CopilotKit cards and Groq voice integration for budget-override approvals; the current dashboard renders a static table from `/api/summary` without CopilotKit or Groq voice SDKs.
- **Logic Shortcuts (`verifier/verify_ledger.py`)**: The design specifies writing the head hash to an external write-once store (e.g., S3 Object Lock via `ANCHOR_S3_BUCKET`); `verify_ledger.py` currently only appends to a local JSONL file (`ANCHOR_STORE_PATH`).
- **Logic Shortcuts (`workflows/src/tools/composio.ts`)**: `executeComposioWrite` is a stub returning a synthetic `externalId` instead of invoking the Composio SDK against NetSuite/SAP/Salesforce.
- **Missing Features (`workflows/src/workflows/erp-write.ts`)**: `console/app/api/approvals/route.ts` forwards approval signals to `http://workflows:4100/workflows/{id}/signal`, but `erp-write.ts` only exports `ErpWriteWorkflowEngine` without an HTTP server listening on port `4100`.
- **Incomplete Models / Persistence (`workflows/src/workflows/erp-write.ts`)**: `ErpWriteWorkflowEngine` stores suspended workflow runs in an in-memory `Map` rather than persisting state to PostgreSQL.
