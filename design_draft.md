# Sovereign AI Gateway & FinOps Control Plane

*   **Author:** Antigravity
*   **Status:** Draft
*   **Date:** 2026-11-30
*   **Source:** Master Specification (Google Doc `15ML3qQu9hlNop-oiRlEzMJ_mJ0e_UzYJFE8ik0g0Jjk`)

--------------------------------------------------------------------------------

## Overview

The Sovereign AI Gateway & FinOps Control Plane is a self-hosted stack that sits between a company's applications and external AI model providers. Every AI request passes through it. The stack removes sensitive personal data from prompts before they leave the company's network, charges each request to a department's budget, stops requests that exceed that budget, and writes every request to an append-only audit table in PostgreSQL. Agent workflows that touch finance or CRM systems pause for a human approval before they act.

It runs as a Docker Compose stack inside the client's own regional network. It makes no calls to outside telemetry services, and it uses only MIT- or Apache-2.0-licensed components.

## The Problem

Mid-market and enterprise companies in regulated sectors (fintech, banking, holding groups, healthcare, B2B SaaS) are deploying LLMs and agents faster than their controls can keep up. Four pain points result:

*   **Uncontrolled spend.** AI API costs arrive as one provider invoice. Finance cannot tell which department or project caused them, and nothing stops a team from exceeding its budget.
*   **Data leaving the perimeter.** Staff paste personal and financial data into prompts. This conflicts with GDPR, the EU AI Act, SOC 2, and GCC data-residency rules.
*   **No audit trail.** Few companies can show an auditor who sent what to which model, what it cost, and what was blocked.
*   **Unsupervised agents and bad arithmetic.** Agents that write to ERP or CRM systems act without approval. LLMs also get sums and currency conversions wrong.

Existing options each cover only part of this. Software shops build wrappers with no accounting controls. Advisory firms write policy documents with no technical enforcement. Hosted governance SaaS products break data-residency rules.

The proposed solution is one gateway that enforces these controls in code, with all financial arithmetic done by SQL or Python and never by a model.

## Goals

1.  **Redact before egress.** Detect and mask personal data (including regional identifiers for GCC, EU, and US) in every prompt inside the client network, before any external call.
2.  **Enforce budgets per cost center.** Issue one virtual API key per department. Track token usage per request and reject requests once the monthly dollar ceiling is reached. Send a Slack alert as spend approaches the ceiling.
3.  **Keep an immutable audit ledger.** Record every request in `ai_gateway_audit_log` (caller, model, tokens, cost, redaction outcome, decision). Application roles cannot update or delete rows.
4.  **Report spend deterministically.** Provide the `v_executive_ai_finops_summary` view and a chargeback ledger. All calculations, including currency conversion, run in SQL or Python.
5.  **Require human approval for consequential actions.** Agent workflows pause before any ERP/CRM write or outbound communication and resume only after an approver acts.
6.  **Give executives a dashboard.** A Next.js console shows utilization, blocked data leaks, and budget-override requests, with approval through cards or voice.
7.  **Deploy on a single host.** One Docker Compose stack on an isolated bridge network (`sovereign_net`). Only ports 80 and 443 are exposed.
8.  **Support the four-tier engagement model.** The stack can be delivered as the 5-day audit, the 4-week rollout, the monthly retainer, and the departmental agent modules.

## Non-Goals

*   Replacing the client's identity provider. The gateway validates SSO/JWT tokens issued by it.
*   Letting a language model perform accounting math, variance aggregation, or budget checks.
*   Building a general-purpose multi-tenant SaaS. Each client gets its own deployment.
*   Training or hosting foundation models. The gateway routes to external or client-hosted providers.
*   Depending on proprietary vendors for any core layer.
*   Sales and go-to-market material (market sizing, pricing, outbound cadence, pitch deck, MEDDPICC). These stay in the master specification and are outside this engineering design.
*   Multi-host or Kubernetes deployment. Single-host Compose is the scope for now.

## Open Questions

*   **Currency conversion**: Where are exchange rates stored and who updates them? The specification fixes the AED (3.673) and SAR (3.750) pegs but does not say how rates for other currencies are sourced.
*   **External anchor target**: Which write-once store receives the ledger head hash (object storage with retention lock, or a client-owned system)? This depends on the client's environment.
*   **Audit credit window**: The 14-day credit rule is a commercial term, not a gateway feature. Confirm it stays out of scope for the software.

## Technical Plan (Architecture)

### Request flow

```text
Client app / agent
      |  HTTPS (TLS 1.3), SSO/JWT
      v
[1] Caddy ---- rate limit, JWT check ----+
      |                                   |
      v                                   |
[2] Presidio Analyzer -> Anonymizer       |  (redacts PII, returns entity list)
      |                                   |
      v                                   |
[3] LiteLLM Proxy  <-- virtual key = cost center
      |   pre-call: budget check (reject with BLOCKED_BUDGET)
      |   route to model / fallback
      v
 External or client-hosted LLM provider
      |
      v
[4] PostgreSQL 16: ai_gateway_audit_log (hash-chained, append-only)
      |
      +--> v_executive_ai_finops_summary --> [5] Next.js console (CopilotKit, Groq voice)
      |
 [6] Mastra workflows + Composio -> ERP/CRM (suspend until human approves)
```

All containers run on the `sovereign_net` bridge network. Only Caddy publishes ports 80 and 443.

### Components

1.  **Ingress: Caddy (`caddy:2-alpine`).** Terminates TLS, rate-limits, and validates JWTs from the client's identity provider. Caddy is the default, matching the reference Compose file. Kong Gateway is a documented swap for clients that already run Kong or need LDAP/AD integration through it. The swap changes only this layer.
2.  **Edge privacy: Presidio Analyzer and Anonymizer.** Runs in the stack. Built-in recognizers plus custom regional recognizers (GCC IDs such as Emirates ID, EU national IDs and IBANs, US SSN). It redacts the prompt and returns the entity list (type, offset, score). Redaction runs before LiteLLM, so unredacted text never reaches the proxy's provider call.
3.  **AI proxy: LiteLLM.** One virtual key per cost center. Before each call it compares month-to-date spend with `monthly_budget_usd` and rejects with `BLOCKED_BUDGET` when exceeded. It sends Slack alerts at configured thresholds and applies model routing and fallback. Each call, allowed or blocked, is logged.
4.  **Ledger: PostgreSQL 16 (pgvector, uuid-ossp).** Tables `department_cost_centers` and `ai_gateway_audit_log`, plus the view `v_executive_ai_finops_summary`. Detailed below.
5.  **Console: Next.js with CopilotKit and Groq voice.** Reads the summary view through a server-side API. Shows utilization, blocked leaks, and budget-override requests.
6.  **Workflows: Mastra with Composio.** Deterministic state machines. The LLM only parses intent. Any write to ERP/CRM or any outbound message puts the workflow in a suspended state until an authorized approver approves in the console. Rejection ends the workflow.

### Data contract

*   The database column stays `department_code`. The view and API expose it as `cost_center_code` in the format `CC-REGION-CODE`.
*   `pii_entities_redacted` is JSONB in the log (entity type, offsets, scores). The view exposes `pii_redactions_triggered` (integer) and the API exposes `redacted_types` (string array).
*   The view exposes `mtd_spend_usd`, `budget_utilization_pct`, `total_requests`, `pii_redactions_triggered`, and `over_budget_blocks`, as in the master specification.
*   All sums, percentages and currency conversions happen in SQL or Python. The pegs are AED 3.673 and SAR 3.750 per USD. Other rates are an open question.

### Ledger immutability (author decision: option C)

1.  **Privileges.** The gateway role has `INSERT` and `SELECT` on `ai_gateway_audit_log` only. No role used by an application has `UPDATE`, `DELETE`, or `TRUNCATE`.
2.  **Triggers.** A `BEFORE UPDATE OR DELETE` trigger raises an exception, and a statement-level trigger blocks `TRUNCATE`. This covers a superuser mistake, not malice.
3.  **Hash chain.** Each row stores `prev_hash` and `row_hash = SHA-256(prev_hash || canonical row content)`. A `BEFORE INSERT` trigger computes them under an advisory lock so concurrent inserts stay ordered. This serializes writes. Throughput is limited to what one ordered insert path can handle.
4.  **Verifier.** A scheduled job recomputes the chain and reports the first broken row.
5.  **External anchor.** At a fixed interval the job writes the latest `row_hash` and row id to a write-once store outside the database host. An attacker with database superuser rights who rewrites rows and recomputes the chain is detected, because the anchored hash no longer matches.

Failure conditions: a superuser who also controls the anchor store defeats the scheme. If anchoring stops, tampering between anchors is undetected until the next anchor. The serialized insert path is a write bottleneck at high request rates.

### Failure behavior

*   If Presidio is unavailable, requests are rejected. They are not forwarded unredacted.
*   If the ledger insert fails, the call result is not returned to the client.
*   If the budget check cannot read spend, the request is rejected.

## Alternatives Considered

### Alternative A: Kong Gateway as the default ingress

*   **Pros**: Fits clients that already run Kong. Integrates with LDAP/AD and central API management. Has a plugin ecosystem for auth and rate limiting.
*   **Cons**: More containers and memory than Caddy. More configuration. The reference Compose file does not include it.
*   **Reason for Rejection**: Rejected by author: Caddy gives automatic TLS and a short config for a single-host stack. Kong stays a documented swap for clients that need it.

### Alternative B: Hosted AI governance SaaS

*   **Pros**: No infrastructure to run. Faster initial setup. The vendor maintains the product.
*   **Cons**: Prompts and metadata pass through the vendor's cloud, which conflicts with data-residency rules (GCC mandates, GDPR, SOC 2 scope). Adds a proprietary supplier dependency. Gives no control over how the ledger is stored or protected.
*   **Reason for Rejection**: Rejected by author: it breaks the sovereignty requirement, and the target clients cannot send prompts to a third-party cloud.

### Alternative C: Custom wrapper around provider APIs

*   **Pros**: Smallest initial build. Easy to write for one application.
*   **Cons**: Usually has no per-department budgets, redaction before egress, tamper-evident logging, or approval gates. Each new application needs its own copy of the logic. Spend and audit data end up scattered.
*   **Reason for Rejection**: Rejected by author: it does not meet the budget, audit, and approval goals, and the controls would have to be rebuilt per application.

### Alternative D: Weaker ledger immutability (options A and B from the author decision)

*   **Pros**: Option A (privileges and triggers) is simple and adds no write bottleneck. Option B (adding a hash chain) detects edits by anyone who cannot rewrite the whole chain.
*   **Cons**: Option A does not detect a superuser's changes. Option B is defeated if a superuser rewrites the chain and recomputes hashes.
*   **Reason for Rejection**: Rejected by author: external anchoring of the head hash is required so that a database superuser's rewrite is detectable.

## Detailed Implementation Plan

The repository is empty, so every file is new. Paths are relative to the repository root. Python 3.12 is used for the verifier and tests; TypeScript for the console and workflows.

### Target Files to Create/Modify

#### 1. `./docker-compose.yml` (Create)

*   **Type / Scope**: Infrastructure.
*   **Proposed Changes**: Services `caddy`, `postgres`, `presidio-analyzer`, `presidio-anonymizer`, `litellm`, `console`, `workflows`, `ledger-verifier`. Single network `sovereign_net`. Only `caddy` publishes 80 and 443. Postgres has a healthcheck, and dependent services use `depends_on: condition: service_healthy`. Images are pinned to explicit versions. Postgres variables keep the master specification's defaults (`sovereign_admin`, `change_me_strong_password`, `ai_governance_ledger`), as decided by the author. Because this default is public, `docs/OPERATIONS.md` must state that it has to be changed before any real data is loaded.

#### 2. `./.env.example` (Create)

*   **Type / Scope**: Config template.
*   **Proposed Changes**: Lists required variables (Postgres credentials, LiteLLM master key, provider keys, JWT issuer/JWKS URL, Slack webhook, Groq key, anchor store endpoint and credentials). Contains placeholders only.

#### 3. `./caddy/Caddyfile` (Create)

*   **Type / Scope**: Ingress config.
*   **Proposed Changes**: TLS, rate limit per key, JWT validation against the configured JWKS, routes `/v1/*` to the redaction path and `/` to the console. Includes commented notes on swapping in Kong.

#### 4. `./presidio/recognizers/` (Create: `gcc.yaml`, `eu.yaml`, `us.yaml`)

*   **Type / Scope**: Presidio custom recognizer definitions.
*   **Proposed Changes**: Patterns with validation and context words for Emirates ID, Saudi national ID, EU national IDs, IBAN, US SSN. Each file lists score thresholds.

#### 5. `./gateway/redaction_hook.py` (Create)

*   **Type / Scope**: LiteLLM pre-call hook (Python).
*   **Proposed Changes**: Calls Analyzer then Anonymizer on each message, replaces the prompt with the redacted text, and attaches the entity list to request metadata for logging. On any error raises, so the call is rejected.

#### 6. `./gateway/budget_hook.py` (Create)

*   **Type / Scope**: LiteLLM pre-call hook (Python).
*   **Proposed Changes**: Reads month-to-date spend and budget for the key's cost center from Postgres. Rejects with status `BLOCKED_BUDGET` if exceeded, and on read failure. Marks alerts at configured percentages.

#### 7. `./gateway/ledger_callback.py` (Create)

*   **Type / Scope**: LiteLLM success/failure callback (Python).
*   **Proposed Changes**: Inserts one `ai_gateway_audit_log` row per call (allowed, blocked, or failed). Returns failure to the caller if the insert fails.

#### 8. `./litellm/config.yaml` (Create)

*   **Type / Scope**: LiteLLM config.
*   **Proposed Changes**: Model list, fallback routes, registered hooks and callback, virtual-key settings, Slack alert thresholds.

#### 9. `./db/init/001_schema.sql` (Create)

*   **Type / Scope**: SQL.
*   **Proposed Changes**: Extensions `pgvector`, `uuid-ossp`. Tables `department_cost_centers` (`department_code`, `department_name`, `region`, `monthly_budget_usd`) and `ai_gateway_audit_log` (`audit_id`, `request_timestamp`, `department_code`, `model`, token counts, `total_cost_usd`, `gateway_status`, `pii_entities_redacted` JSONB, `prev_hash`, `row_hash`). Roles `gateway_writer`, `console_reader`, `verifier`.

#### 10. `./db/init/002_immutability.sql` (Create)

*   **Type / Scope**: SQL.
*   **Proposed Changes**: Grants limited to `INSERT, SELECT`. Triggers blocking update, delete and truncate. `BEFORE INSERT` trigger that takes an advisory lock, reads the last `row_hash`, and computes `prev_hash` and `row_hash`.

#### 11. `./db/init/003_views.sql` (Create)

*   **Type / Scope**: SQL.
*   **Proposed Changes**: `v_executive_ai_finops_summary` with columns named per the data contract. Currency rate table and conversion function that do all conversion in SQL.

#### 12. `./verifier/verify_ledger.py` (Create)

*   **Type / Scope**: Python job.
*   **Proposed Changes**: Recomputes the chain, reports the first broken row id, then writes the head hash and row id to the anchor store and compares against the previous anchor. Exits nonzero and posts a Slack alert on mismatch. Runs on an interval from the `ledger-verifier` service.

#### 13. `./console/` (Create: Next.js app)

*   **Type / Scope**: TypeScript web app. Key files: `app/page.tsx`, `app/api/summary/route.ts`, `components/SovereignFinOpsDashboard.tsx`, `app/api/approvals/route.ts`.
*   **Proposed Changes**: Dashboard bound to the view's columns. The API route maps `cost_center_code` and `redacted_types`. CopilotKit cards and Groq voice for approvals. The approvals route verifies the approver's role from the JWT before resuming a workflow.

#### 14. `./workflows/` (Create: Mastra project)

*   **Type / Scope**: TypeScript. Key files: `src/workflows/erp-write.ts`, `src/tools/composio.ts`.
*   **Proposed Changes**: Workflow with steps parse, validate, suspend for approval, execute, and record. Execution runs only after an approve signal. Reject ends the run.

#### 15. `./tests/` (Create)

*   **Type / Scope**: Tests. Files: `test_redaction_hook.py`, `test_budget_hook.py`, `test_ledger_immutability.py`, `test_verifier.py`, `test_summary_view.py`, and `console/__tests__/summary.test.ts`, `workflows/test/approval.test.ts`.
*   **Proposed Changes**: Cover each behavior in the Verification Plan.

#### 16. `./docs/OPERATIONS.md` and `./README.md` (Create)

*   **Type / Scope**: Documentation.
*   **Proposed Changes**: Setup, environment variables, Kong swap procedure, anchor store setup, backup and restore, verifier alert handling.

#### 17. `./docs/designs/sovereign-ai-gateway.md` (Create)

*   **Type / Scope**: This design, saved at finalization.

### Verification Plan

*   **Compilation/Build**: `docker compose build`; `npm run build` in `console/` and `workflows/`.
*   **Unit Tests**: `pytest tests/`; `npm test` in `console/` and `workflows/`.
*   **Static Analysis & Linting**: `ruff check`, `mypy gateway verifier`, `eslint`, `tsc --noEmit`, `sqlfluff lint db/`.
*   **Test Coverage Requirement**: 85% or better branch coverage on `gateway/` and `verifier/`.
*   **E2E/Integration**: Compose-based tests with a stub provider:
    *   A prompt with a test Emirates ID reaches the stub redacted.
    *   A request past the budget returns `BLOCKED_BUDGET` and creates a log row.
    *   Presidio stopped: the request is rejected and nothing reaches the stub.
    *   `UPDATE`, `DELETE`, `TRUNCATE` as every application role fail.
    *   Editing a row as superuser makes the verifier report that row.
    *   Rewriting the chain as superuser fails against the anchored hash.
    *   A workflow stays suspended until approved, and rejection ends it.

--------------------------------------------------------------------------------

*Drafted with EGM*



