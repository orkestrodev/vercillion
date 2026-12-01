# Sovereign AI Gateway & FinOps Control Plane Blueprint

## System Overview
Self-hosted, single-host AI governance gateway enforcing pre-egress PII redaction, deterministic department budget controls, an append-only hash-chained PostgreSQL audit ledger, executive FinOps reporting, and human-in-the-loop ERP/CRM workflows.

- **Ingress (`caddy`)**: TLS termination (`CADDY_DOMAIN`), per-key rate limiting, and JWKS JWT validation.
- **Edge Privacy (`presidio-analyzer`, `presidio-anonymizer`)**: Regional recognizers for GCC (Emirates ID, Saudi National ID), EU (IBAN, National ID), and US (SSN).
- **AI Proxy (`litellm`)**: Fail-closed pre-call hooks and immutable audit logging.
- **Ledger (`postgres`)**: PostgreSQL 16 with `pgvector`, `pgcrypto`, append-only triggers, advisory-locked SHA-256 hash chaining, and least-privilege `LOGIN` roles.
- **Verifier (`ledger-verifier`)**: Scheduled hash-chain verification and S3 Object Lock external head-hash anchoring.

## Subdirectories & System Boundaries
- `gateway`: [./gateway/README.md](./gateway/README.md) - LiteLLM `CustomLogger` pre-call hooks (`redaction_hook.py`, `budget_hook.py`) and audit callback (`ledger_callback.py`).
- `db`: [./db/README.md](./db/README.md) - PostgreSQL 16 schema, immutability triggers, FinOps views, workflow persistence tables, and least-privilege role scripts.
- `verifier`: [./verifier/README.md](./verifier/README.md) - Scheduled SHA-256 hash-chain verifier and S3 Object Lock anchoring daemon.
- `console`: [./console/README.md](./console/README.md) - Next.js 15 Executive FinOps Console, JWT/JWKS approvals API, and Groq voice intent route.
- `workflows`: [./workflows/README.md](./workflows/README.md) - Human-in-the-loop ERP/CRM approval state machine, PostgreSQL store, HTTP server, and Composio wrapper.
- `scripts`: [./scripts/README.md](./scripts/README.md) - Localhost-only interactive Client Onboarding Wizard UI (`setup-wizard.mjs`).

## Global Invariants
- **Fail-Closed Privacy & Budgets:** Presidio unavailability sets `BLOCKED_PII` and rejects the prompt before egress; budget lookup failures or spend `>= monthly_budget_usd` reject with `BLOCKED_BUDGET`.
- **Append-Only Tamper-Evident Ledger:** `ai_gateway_audit_log` blocks `UPDATE`/`DELETE`/`TRUNCATE` via privileges and triggers, serializes SHA-256 hash chaining under advisory lock `7391042`, and fails closed if external anchor verification or S3 Object Lock upload fails.
- **Deterministic Financial Math:** All MTD spend, budget utilization, and currency conversions (`USD`, `AED`, `SAR`) execute in SQL (`v_executive_ai_finops_summary`, `fn_convert_usd`), never in an LLM.
- **Human-in-the-Loop Writes:** ERP/CRM writes start in `SUSPENDED_FOR_APPROVAL` and execute only after an authorized approver JWT signals `approve`.

## Global Side Effects
- All runtime containers communicate over the isolated Docker bridge network `sovereign_net`; only `caddy` publishes ports `80` and `443`.
- Outbound network traffic is restricted to configured LLM providers, IdP JWKS, Slack alerting webhook, S3 Object Lock anchor bucket, Groq API, and Composio API.

## System Verification
- Run: `ruff check gateway/ verifier/ tests/ && pytest tests/ -v && npm --prefix console test && npm --prefix workflows test && node --test tests/test_setup_wizard.mjs`

## Quickstart & Deployment
- **Step-by-Step Client Deployment:** [docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md)
- **Operations & Incident Runbook:** [docs/OPERATIONS.md](docs/OPERATIONS.md)

```bash
node scripts/setup-wizard.mjs   # Launch localhost-only Onboarding Wizard (127.0.0.1:3099)
docker compose up -d --build
```
