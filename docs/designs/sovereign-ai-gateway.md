# Sovereign AI Gateway & FinOps Control Plane

*   **Author:** Antigravity
*   **Status:** Draft
*   **Date:** 2026-11-30
*   **Source:** Master Specification (Google Doc `15ML3qQu9hlNop-oiRlEzMJ_mJ0e_UzYJFE8ik0g0Jjk`)

--------------------------------------------------------------------------------

## Overview

The Sovereign AI Gateway & FinOps Control Plane is a self-hosted stack that sits between a company's applications and external AI model providers. Every AI request passes through it. The stack masks personal data that matches its configured recognizers before prompts leave the company's network, charges each request to a department's budget, stops requests that exceed that budget, and writes every request to an append-only audit table in PostgreSQL. Agent workflows that touch finance or CRM systems pause for a human approval before they act.

It runs as a Docker Compose stack inside the client's own regional network. It is designed to need no outside telemetry services and to use only MIT- or Apache-2.0-licensed components. Both properties must be verified before release.

## The Problem

Mid-market and enterprise companies in regulated sectors (fintech, banking, holding groups, healthcare, B2B SaaS) are deploying LLMs and agents faster than their controls can keep up. Four pain points result:

*   **Uncontrolled spend.** AI API costs arrive as one provider invoice. Finance cannot tell which department or project caused them, and nothing stops a team from exceeding its budget.
*   **Data leaving the perimeter.** Staff paste personal and financial data into prompts. This conflicts with GDPR, the EU AI Act, SOC 2, and GCC data-residency rules.
*   **No audit trail.** Few companies can show an auditor who sent what to which model, what it cost, and what was blocked.
*   **Unsupervised agents and bad arithmetic.** Agents that write to ERP or CRM systems act without approval. LLMs also get sums and currency conversions wrong.

Existing options each cover only part of this. Software shops build wrappers with no accounting controls. Advisory firms write policy documents with no technical enforcement. Hosted governance SaaS products break data-residency rules.

The proposed solution is one gateway that enforces these controls in code, with all financial arithmetic done by SQL or Python and never by a model.

## Goals

1.  **Redact before egress.** Detect and mask personal data (including regional identifiers for GCC, EU, and US) that matches the configured recognizers above the score threshold, inside the client network, before any external call.
2.  **Enforce budgets per cost center.** Issue one virtual API key per department. Track token usage per request and reject requests once the monthly dollar ceiling is reached. Send a Slack alert as spend approaches the ceiling.
3.  **Keep a tamper-evident audit ledger.** Record every request in `ai_gateway_audit_log` (caller, model, tokens, cost, redaction outcome, decision). Application roles cannot update or delete rows.
4.  **Report spend deterministically.** Provide the `v_executive_ai_finops_summary` view and a chargeback view of spend per cost center. All calculations, including currency conversion, run in SQL or Python.
5.  **Require human approval for consequential actions.** Agent workflows pause before any ERP/CRM write or outbound communication and resume only after an approver acts.
6.  **Give executives a dashboard.** A Next.js console shows utilization and blocked data leaks, with approval through cards or voice.
7.  **Deploy on a single host.** One Docker Compose stack on an isolated bridge network (`sovereign_net`). Only ports 80 and 443 are exposed.

### Phasing

1.  **Phase 1: gateway.** Caddy, Presidio redaction, LiteLLM budgets, PostgreSQL ledger, verifier and external anchor. Exit check: the E2E tests for redaction, budget, immutability and verifier pass. The anchor target (Open Questions) must be decided first.
2.  **Phase 2: console.** Read-only dashboard on `v_executive_ai_finops_summary`.
3.  **Phase 3: approvals.** Mastra/Composio workflows and approval in the console. Voice approval is optional and is cut first if scope must shrink.

## Non-Goals

*   Replacing the client's identity provider. The gateway validates SSO/JWT tokens issued by it.
*   Letting a language model perform accounting math, variance aggregation, or budget checks.
*   Building a general-purpose multi-tenant SaaS. Each client gets its own deployment.
*   Training or hosting foundation models. The gateway routes to external or client-hosted providers.
*   Depending on proprietary vendors for any core layer.
*   Sales and go-to-market material (market sizing, pricing, outbound cadence, pitch deck, MEDDPICC). These stay in the master specification and are outside this engineering design.
*   Multi-host or Kubernetes deployment. Single-host Compose is the scope for now.

## Technical Plan (Architecture)

### Request flow

```text
Client app / agent
      |  HTTPS (TLS 1.3), SSO/JWT
      v
[1] Caddy ---- rate limit, JWT check
      |
      v
[3] LiteLLM Proxy  <-- virtual key = cost center
      |   pre-call hook: calls [2] Presidio Analyzer -> Anonymizer (redacts PII, returns entity list)
      |   pre-call hook: budget check (reject with BLOCKED_BUDGET)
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
2.  **Edge privacy: Presidio Analyzer and Anonymizer.** Runs in the stack. Built-in recognizers plus custom regional recognizers (GCC IDs such as Emirates ID, EU national IDs and IBANs, US SSN). It redacts the prompt and returns the entity list (type, offset, score). Redaction runs as a LiteLLM pre-call hook, before the provider call.
3.  **AI proxy: LiteLLM.** One virtual key per cost center. Before each call it compares month-to-date spend with `monthly_budget_usd` and rejects with `BLOCKED_BUDGET` when exceeded. It sends Slack alerts at configured thresholds and applies model routing and fallback. Each call, allowed or blocked, is logged.
4.  **Ledger: PostgreSQL 16 (uuid-ossp, pgcrypto).** Tables `department_cost_centers` and `ai_gateway_audit_log`, plus the view `v_executive_ai_finops_summary`. Detailed below.
5.  **Console: Next.js with CopilotKit and Groq voice.** Reads the summary view through a server-side API. Shows utilization and blocked leaks.
6.  **Workflows: Mastra with Composio.** Deterministic state machines. The LLM only parses intent. Any write to ERP/CRM or any outbound message puts the workflow in a suspended state until an authorized approver approves in the console. Rejection ends the workflow.

### Data contract

*   The cost center is `department_code` in the table, the view and the API, for example `CC-UAE-FIN`.
*   `pii_entities_redacted` is JSONB in the log (entity type, offsets, scores). The view exposes `pii_redactions_triggered` (integer) and the API exposes `redacted_types` (string array).
*   The view exposes `mtd_spend_usd`, `budget_utilization_pct`, `total_requests`, `pii_redactions_triggered`, and `over_budget_blocks`, as in the master specification.
*   All sums, percentages and currency conversions happen in SQL or Python. The pegs are AED 3.673 and SAR 3.750 per USD, held as constants in the conversion function. Other currencies are out of scope until a rate source is chosen.

### Ledger immutability

1.  **Privileges.** The gateway role has `INSERT` and `SELECT` on `ai_gateway_audit_log` only. No role used by an application has `UPDATE`, `DELETE`, or `TRUNCATE`.
2.  **Triggers.** A `BEFORE UPDATE OR DELETE` trigger raises an exception, and a statement-level trigger blocks `TRUNCATE`. This covers a superuser mistake. Malice is covered by the anchor below.
3.  **Hash chain.** Each row stores `prev_hash` and `row_hash = SHA-256(prev_hash || canonical row content)`. A `BEFORE INSERT` trigger computes them under an advisory lock, which serializes writes. Canonical content is a fixed column list hashed in one SQL function, and the first row's `prev_hash` is 32 zero bytes. The Python verifier uses the same field list and encoding.
4.  **Verifier.** A scheduled job recomputes the chain and reports the first broken row.
5.  **External anchor.** At a fixed interval the job writes the latest `row_hash` and row id to a write-once store outside the database host. An attacker with database superuser rights who rewrites rows and recomputes the chain is detected, because the anchored hash no longer matches.

Failure conditions: a superuser who also controls the anchor store defeats the scheme. If anchoring stops, tampering between anchors is undetected until the next anchor. The serialized insert path is a write bottleneck at high request rates.

## Risks & Mitigations

*   **Presidio misses an entity.** Detection is probabilistic. Mitigation: custom regional recognizers, score thresholds in configuration, and tests with known identifiers. Arabic-language prompts need explicit recognizer coverage and are not yet tested.
*   **Dependency outage.** If Presidio is unavailable, requests are rejected and not forwarded unredacted. Audit writes use two-row append-only logging: an `INTENT` row prior to provider egress, and an `OUTCOME` row upon completion (linked by `request_id`). If an intent insert fails, the request is aborted before reaching the provider. If the outcome insert fails or crashes, the intent row remains without an outcome, serving as a deterministic reconciliation signal. If the budget check cannot read spend, the request is rejected with HTTP 429. On one host, one failed dependency stops all AI use. This is accepted for the single-host scope.
*   **Ledger tampering.** Privileges and triggers stop application roles. The hash chain and external anchor detect a superuser rewrite. A superuser who also controls the anchor store defeats the scheme. If anchoring stops, tampering between anchors goes undetected until the next anchor.
*   **Write bottleneck.** The advisory-locked insert path serializes writes. A throughput target must be measured before large rollouts.
*   **Public default credentials.** The Postgres defaults come from the master specification. They must be changed before real data is loaded, as `docs/OPERATIONS.md` states.
*   **Logged content.** The ledger stores the redacted entity list, not raw prompt text.

## Alternatives Considered

LiteLLM, Presidio, Mastra and PostgreSQL are fixed by the master specification and are not re-evaluated here.

### Alternative A: Kong Gateway as the default ingress

*   **Pros**: Fits clients that already run Kong. Integrates with LDAP/AD and central API management. Has a plugin ecosystem for auth and rate limiting.
*   **Cons**: More containers and memory than Caddy. More configuration. The reference Compose file does not include it.
*   **Reason for Rejection**: Caddy gives automatic TLS and a short config for a single-host stack. Kong stays a documented swap for clients that need it.

### Alternative B: Hosted AI governance SaaS

*   **Pros**: No infrastructure to run. Faster initial setup. The vendor maintains the product.
*   **Cons**: Prompts and metadata pass through the vendor's cloud, which conflicts with data-residency rules (GCC mandates, GDPR, SOC 2 scope). Adds a proprietary supplier dependency. Gives no control over how the ledger is stored or protected.
*   **Reason for Rejection**: it breaks the sovereignty requirement, and the target clients cannot send prompts to a third-party cloud.

### Alternative C: Custom wrapper around provider APIs

*   **Pros**: Smallest initial build. Easy to write for one application.
*   **Cons**: Usually has no per-department budgets, redaction before egress, tamper-evident logging, or approval gates. Each new application needs its own copy of the logic. Spend and audit data end up scattered.
*   **Reason for Rejection**: it does not meet the budget, audit, and approval goals, and the controls would have to be rebuilt per application.

### Alternative D: Privileges and triggers only, or a hash chain without an external anchor

*   **Pros**: Privileges and triggers alone are simple and adds no write bottleneck. A hash chain without an anchor detects edits by anyone who cannot rewrite the whole chain.
*   **Cons**: Privileges and triggers do not detect a superuser's changes. A hash chain alone is defeated if a superuser rewrites the chain and recomputes hashes.
*   **Reason for Rejection**: external anchoring of the head hash is required so that a database superuser's rewrite is detectable.

## Resolved Decisions & Open Questions

*   **External anchor target**: Resolved: default production implementation uses S3-compatible Object Storage with Object Lock (WORM retention). Local development and test environments use a local append-only volume or mock S3 service.

## Detailed Implementation Plan

The repository holds only `README.md`, `design_draft.md` and `docs/`; all other files are new. Paths are relative to the repository root. Python 3.12 is used for the verifier and tests; TypeScript for the console and workflows.

### Target Files to Create/Modify

#### 1. `./docker-compose.yml` (Create)

*   **Type / Scope**: Infrastructure.
*   **Proposed Changes**: Services `caddy`, `postgres`, `presidio-analyzer`, `presidio-anonymizer`, `litellm`, `console`, `workflows`, `ledger-verifier`. Single network `sovereign_net`. Only `caddy` publishes 80 and 443. Postgres has a healthcheck, and dependent services use `depends_on: condition: service_healthy`. Images are pinned to explicit versions, and a `Dockerfile` per custom service (`caddy`, `gateway`, `verifier`, `console`, `workflows`) is added to the file list. Postgres variables keep the master specification's defaults (`sovereign_admin`, `change_me_strong_password`, `ai_governance_ledger`), as decided by the author. Because this default is public, `docs/OPERATIONS.md` must state that it has to be changed before any real data is loaded.

#### 2. `./.env.example` (Create)

*   **Type / Scope**: Config template.
*   **Proposed Changes**: Lists required variables (Postgres credentials, LiteLLM master key, provider keys, JWT issuer/JWKS URL, Slack webhook, Groq key, anchor store endpoint and credentials). Contains placeholders only.

#### 3. `./caddy/Caddyfile` (Create)

*   **Type / Scope**: Ingress config.
*   **Proposed Changes**: TLS, rate limit per key, JWT validation against the configured JWKS, routes `/v1/*` to LiteLLM and `/` to the console. Stock Caddy lacks rate-limit and JWT modules, so `caddy/Dockerfile` builds Caddy with `xcaddy` plus the rate-limit and JWT plugins. Includes commented notes on swapping in Kong.

#### 4. `./presidio/recognizers/` (Create: `gcc.yaml`, `eu.yaml`, `us.yaml`)

*   **Type / Scope**: Presidio custom recognizer definitions.
*   **Proposed Changes**: Patterns with validation and context words for Emirates ID, Saudi national ID, EU national IDs, IBAN, US SSN. Each file lists score thresholds.

#### 5. `./gateway/redaction_hook.py` (Create)

*   **Type / Scope**: LiteLLM pre-call hook (Python).
*   **Proposed Changes**: Calls Analyzer then Anonymizer on each message, replaces the prompt with the redacted text, and attaches the entity list to request metadata for logging. On any error it raises, so the call is rejected.

#### 6. `./gateway/budget_hook.py` (Create)

*   **Type / Scope**: LiteLLM pre-call hook (Python).
*   **Proposed Changes**: Reads month-to-date spend (calculated over calendar month UTC from `ai_gateway_audit_log` outcome records) and budget ceiling from `department_cost_centers`. Rejects requests with HTTP 429 and error code `BLOCKED_BUDGET` when spend reaches or exceeds `monthly_budget_usd`, or if Postgres read fails. Issues webhook alerts at 80% and 100% thresholds with de-duplication per billing period. Virtual keys map directly to `department_code` via key metadata.

#### 7. `./gateway/ledger_callback.py` (Create)

*   **Type / Scope**: LiteLLM pre-call & post-call / callback hook (Python).
*   **Proposed Changes**: Implements two-row append-only ledger logging. In pre-call (or pre-request), logs an `INTENT` row with caller metadata, model, and prompt redaction entity list; aborts the request if this initial insert fails. In post-call (success or failure/blocked), logs an `OUTCOME` row recording token usage, cost, final status (`ALLOWED`, `BLOCKED_BUDGET`, `BLOCKED_PREVIEW`, `FAILED_PROVIDER`), and links to the `INTENT` record via `request_id`. Blocked budget rejections immediately log a terminal outcome row without calling the provider.

#### 8. `./litellm/config.yaml` (Create)

*   **Type / Scope**: LiteLLM config.
*   **Proposed Changes**: Model list, fallback routes, registered hooks and callback, virtual-key settings, Slack alert thresholds.

#### 9. `./db/init/001_schema.sql` (Create)

*   **Type / Scope**: SQL.
*   **Proposed Changes**: Extensions `uuid-ossp`, `pgcrypto`. Defines table `department_cost_centers` (`department_code VARCHAR(32) PRIMARY KEY`, `department_name TEXT NOT NULL`, `region VARCHAR(16) NOT NULL`, `monthly_budget_usd NUMERIC(12, 4) NOT NULL DEFAULT 0.0000`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`). Defines table `ai_gateway_audit_log` (`audit_id BIGSERIAL PRIMARY KEY`, `request_id UUID NOT NULL`, `entry_type VARCHAR(16) NOT NULL CHECK (entry_type IN ('INTENT', 'OUTCOME'))`, `request_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `department_code VARCHAR(32) NOT NULL REFERENCES department_cost_centers(department_code)`, `caller_identity TEXT`, `model TEXT NOT NULL`, `prompt_tokens INT DEFAULT 0`, `completion_tokens INT DEFAULT 0`, `total_cost_usd NUMERIC(10, 6) DEFAULT 0.000000`, `gateway_status VARCHAR(32) NOT NULL`, `pii_entities_redacted JSONB DEFAULT '[]'::jsonb`, `prev_hash BYTEA NOT NULL`, `row_hash BYTEA NOT NULL`). Seeds baseline cost centers (`CC-UAE-FIN`, `CC-EU-OPS`, `CC-US-ENG`). Creates application roles: `gateway_writer` (INSERT, SELECT on tables), `console_reader` (SELECT on views/tables), and `verifier` (SELECT on audit log).

#### 10. `./db/init/002_immutability.sql` (Create)

*   **Type / Scope**: SQL.
*   **Proposed Changes**: Restricts role permissions; enforces table immutability via `BEFORE UPDATE OR DELETE` trigger raising exceptions, and a statement trigger blocking `TRUNCATE`. Adds `BEFORE INSERT` trigger function (`SECURITY DEFINER`) acquiring a fixed Postgres advisory lock (`hashtext('ai_gateway_audit_log_chain')`). Computes `prev_hash` (retrieving previous row's `row_hash`, or `\x0000000000000000000000000000000000000000000000000000000000000000` for genesis) and `row_hash = digest(prev_hash || canonical_text, 'sha256')`, where `canonical_text` concatenates deterministic string conversions of `request_id`, `entry_type`, `request_timestamp`, `department_code`, `model`, `prompt_tokens`, `completion_tokens`, `total_cost_usd`, `gateway_status`, and jsonb-compacted `pii_entities_redacted`.

#### 11. `./db/init/003_views.sql` (Create)

*   **Type / Scope**: SQL.
*   **Proposed Changes**: `v_executive_ai_finops_summary` with columns named per the data contract. A conversion function with the AED and SAR pegs as constants that does all conversion in SQL. The view also serves as the chargeback view.

#### 12. `./verifier/verify_ledger.py` (Create)

*   **Type / Scope**: Python daemon / scheduled job.
*   **Proposed Changes**: Recomputes hash chain sequentially starting from genesis; compares against computed `row_hash`. On discrepancy, logs first corrupted `audit_id`, posts Slack webhook alert, and exits nonzero. In periodic daemon mode (default 300s interval), reads the current head (`audit_id`, `row_hash`, `timestamp`), writes an immutable anchor object to S3-compatible Object Storage with Object Lock / Legal Hold (or configured mock target in dev), and verifies anchor continuity. Flags orphaned `INTENT` records lacking `OUTCOME` older than 5 minutes as reconciliation discrepancies.

#### 13. `./console/` (Create: Next.js app)

*   **Type / Scope**: TypeScript web app. Key files: `app/page.tsx`, `app/api/summary/route.ts`, `components/SovereignFinOpsDashboard.tsx`, `app/api/approvals/route.ts`.
*   **Proposed Changes**: Dashboard bound to the view's columns. The API route maps `cost_center_code` and `redacted_types`. CopilotKit cards and Groq voice for approvals. The approvals route verifies the approver's role from the JWT before resuming a workflow.

#### 14. `./workflows/` (Create: Mastra project)

*   **Type / Scope**: TypeScript. Key files: `src/workflows/erp-write.ts`, `src/tools/composio.ts`.
*   **Proposed Changes**: Workflow with steps parse, validate, suspend for approval, execute, and record. Execution runs only after an approve signal. Reject ends the run.

#### 15. `./tests/` (Create)

*   **Type / Scope**: Tests. Files: `test_redaction_hook.py`, `test_budget_hook.py`, `test_ledger_immutability.py`, `test_verifier.py`, `test_summary_view.py`, and `console/__tests__/summary.test.ts`, `workflows/test/approval.test.ts`.
*   **Proposed Changes**: Cover each behavior in the Verification Plan.

#### 16. `./docs/OPERATIONS.md` (Create) and `./README.md` (Modify)

*   **Type / Scope**: Documentation.
*   **Proposed Changes**: Setup, environment variables, Kong swap procedure, anchor store setup, backup and restore, verifier alert handling.

#### 17. `./docs/designs/sovereign-ai-gateway.md` (Modify)

*   **Type / Scope**: This design, updated at finalization.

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



