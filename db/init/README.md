# Database Initialization (`db/init`)

## Overview
PostgreSQL 16 bootstrap scripts defining extensions, tables, deterministic FinOps views, append-only immutability triggers, advisory-locked SHA-256 hash chaining, and least-privilege `NOLOGIN`/`LOGIN` roles.

## Interface
- `[001_schema.sql:department_cost_centers]` Cost-center table keyed by `department_code` with `monthly_budget_usd` and `alert_threshold_pct`.
- `[001_schema.sql:currency_exchange_rates]` Currency peg table keyed by `currency_code` (seeded with `USD`, `AED`, `SAR`).
- `[001_schema.sql:ai_gateway_audit_log]` Append-only hash-chained audit table keyed by `seq_id` (`audit_id`, `department_code`, `model`, token counts, `total_cost_usd`, `gateway_status`, `pii_entities_redacted`, `prev_hash`, `row_hash`).
- `[001_schema.sql:gateway_writer]`, `[001_schema.sql:console_reader]`, `[001_schema.sql:verifier]`, `[004_workflows.sql:workflow_runner]` Least-privilege `NOLOGIN` group roles.
- `[002_immutability.sql:fn_prevent_audit_mutation]` & `[002_immutability.sql:fn_compute_audit_row_hash]` Trigger functions blocking mutation and computing SHA-256 chains.
- `[003_views.sql:v_executive_ai_finops_summary]` & `[003_views.sql:fn_convert_usd]` Deterministic FinOps summary view and SQL currency converter.
- `[004_workflows.sql:workflow_runs]` Persistent state table for suspended ERP/CRM approval workflows.
- `[005_login_roles.sh:gateway_writer_user]`, `[005_login_roles.sh:console_reader_user]`, `[005_login_roles.sh:verifier_user]`, `[005_login_roles.sh:workflow_runner_user]` Per-service `LOGIN` roles.

## Invariants
- `[002_immutability.sql:trg_audit_no_update_delete]` & `[002_immutability.sql:trg_audit_no_truncate]` Strictly prohibit `UPDATE`, `DELETE`, and `TRUNCATE` on `ai_gateway_audit_log`; `PUBLIC` and application roles have `UPDATE, DELETE, TRUNCATE` revoked.
- `[002_immutability.sql:trg_audit_compute_hash]` Serializes concurrent inserts via `pg_advisory_xact_lock(7391042)` and computes linear SHA-256 chains starting from `repeat('0', 64)`.
- `[003_views.sql:v_executive_ai_finops_summary]` Sums only `ALLOWED` MTD spend, avoids divide-by-zero when `monthly_budget_usd = 0`, and rounds utilization to 2 decimal places.
- `[004_workflows.sql:workflow_runs]` Enforces `state IN ('PARSED', 'VALIDATED', 'SUSPENDED_FOR_APPROVAL', 'EXECUTED', 'REJECTED')`.

## Side Effects
- `[001_schema.sql:uuid-ossp]` Enables `uuid-ossp`, `pgcrypto`, and `vector` extensions and seeds fixed `USD`/`AED`/`SAR` exchange rates.
- `[002_immutability.sql:trg_audit_compute_hash]` Acquires transaction-scoped advisory lock `7391042` and populates `NEW.prev_hash` and `NEW.row_hash` on every insert.
- `[005_login_roles.sh:ON_ERROR_STOP=1]` Executes `psql` under `set -euo pipefail` to provision `LOGIN` users from environment variables.

## Verification
- Run: `pytest tests/test_ledger_immutability.py tests/test_summary_view.py`
