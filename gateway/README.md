# Gateway (`gateway`)

## Overview
LiteLLM Proxy pre-call hooks and completion callbacks enforcing fail-closed PII redaction via Presidio, deterministic per-department monthly budget ceilings, and append-only audit logging to PostgreSQL.

## Interface
- `[budget_hook.py:BudgetExceededError]` PermissionError subclass carrying `status` (default `"BLOCKED_BUDGET"`).
- `[budget_hook.py:BudgetHook]` LiteLLM `CustomLogger` subclass exposing `__init__(db_conn_factory=None, slack_webhook_url=None)` and `async_pre_call_hook(user_api_key_dict, cache, data, call_type)`.
- `[budget_hook.py:budget_hook]` Module-level default `BudgetHook()` singleton.
- `[ledger_callback.py:LedgerWriteError]` RuntimeError subclass raised when inserting into `ai_gateway_audit_log` fails.
- `[ledger_callback.py:LedgerCallback]` LiteLLM `CustomLogger` subclass exposing `record_audit_event(event)`, `async_log_success_event(...)`, and `async_log_failure_event(...)`.
- `[ledger_callback.py:ledger_callback]` Module-level default `LedgerCallback()` singleton.
- `[redaction_hook.py:PresidioUnavailableError]` RuntimeError subclass raised when Presidio Analyzer or Anonymizer fails or is unreachable.
- `[redaction_hook.py:RedactionHook]` LiteLLM `CustomLogger` subclass exposing `redact_text(text, client)` and `async_pre_call_hook(...)`.
- `[redaction_hook.py:redaction_hook]` Module-level default `RedactionHook()` singleton.

## Invariants
- `[budget_hook.py:BudgetHook.async_pre_call_hook]` Fail-closed on DB/lookup errors and whenever `mtd_spend_usd >= budget_usd`, setting `metadata["gateway_status"] = "BLOCKED_BUDGET"` and raising `BudgetExceededError`.
- `[budget_hook.py:BudgetHook._fetch_budget_and_spend]` Sums only `ALLOWED` rows from `date_trunc('month', NOW())` onward and rejects unknown `department_code` values with `ValueError`.
- `[budget_hook.py:BudgetHook.async_pre_call_hook]` Deduplicates Slack alerts to at most once per `(department_code, YYYY-MM)` UTC period via `self._alerted_periods`.
- `[redaction_hook.py:RedactionHook.async_pre_call_hook]` Fail-closed PII redaction: on `PresidioUnavailableError`, sets `metadata["gateway_status"] = "BLOCKED_PII"` and re-raises without forwarding unredacted prompts.
- `[ledger_callback.py:LedgerCallback.record_audit_event]` Wraps database/serialization failures in `LedgerWriteError`; `[ledger_callback.py:LedgerCallback.async_log_failure_event]` coerces unknown statuses to `"ERROR"`.

## Side Effects
- `[budget_hook.py:BudgetHook._fetch_budget_and_spend]` Queries PostgreSQL (`GATEWAY_LEDGER_DATABASE_URL` or `DATABASE_URL`) offloaded via `asyncio.to_thread`.
- `[budget_hook.py:BudgetHook._send_slack_alert]` Sends outbound HTTP `POST` (`timeout=3.0`) to `SLACK_WEBHOOK_URL` when utilization reaches `alert_threshold_pct`.
- `[redaction_hook.py:RedactionHook.redact_text]` Sends outbound HTTP `POST` requests to `PRESIDIO_ANALYZER_URL/analyze` and `PRESIDIO_ANONYMIZER_URL/anonymize` and mutates `data["messages"]` and `data["metadata"]` in place.
- `[ledger_callback.py:LedgerCallback.record_audit_event]` Executes `INSERT` and `conn.commit()` into `ai_gateway_audit_log` offloaded via `asyncio.to_thread`.

## Verification
- Run: `pytest tests/test_redaction_hook.py tests/test_budget_hook.py tests/test_ledger_immutability.py tests/test_e2e_integration.py`
