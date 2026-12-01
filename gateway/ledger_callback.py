"""LiteLLM CustomLogger callback for append-only PostgreSQL audit logging."""

import asyncio
import json
import os
from collections.abc import Callable
from typing import Any

try:
    from litellm.integrations.custom_logger import CustomLogger as _BaseLogger
except ImportError:  # pragma: no cover
    _BaseLogger = object


class LedgerWriteError(RuntimeError):
    """Raised when inserting into ai_gateway_audit_log fails."""


class LedgerCallback(_BaseLogger):
    """Writes every allowed, blocked, or failed request to ai_gateway_audit_log."""

    def __init__(self, db_conn_factory: Callable[[], Any] | None = None) -> None:
        self.db_conn_factory = db_conn_factory

    def _get_connection(self) -> Any:
        if self.db_conn_factory is not None:
            return self.db_conn_factory()
        import psycopg

        dsn = os.getenv("GATEWAY_LEDGER_DATABASE_URL") or os.getenv("DATABASE_URL")
        if not dsn:
            raise RuntimeError("GATEWAY_LEDGER_DATABASE_URL / DATABASE_URL is not configured")
        return psycopg.connect(dsn)

    def record_audit_event(self, event: dict[str, Any]) -> None:
        """Insert a single audit row. Raises LedgerWriteError on failure."""
        query = """
            INSERT INTO ai_gateway_audit_log (
                department_code,
                caller_id,
                model,
                prompt_tokens,
                completion_tokens,
                total_cost_usd,
                gateway_status,
                pii_entities_redacted
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb);
        """
        try:
            with self._get_connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        query,
                        (
                            event.get("department_code", "CC-DEFAULT-001"),
                            event.get("caller_id", "unknown"),
                            event.get("model", "unknown"),
                            int(event.get("prompt_tokens", 0)),
                            int(event.get("completion_tokens", 0)),
                            float(event.get("total_cost_usd", 0.0)),
                            event.get("gateway_status", "ALLOWED"),
                            json.dumps(event.get("pii_entities_redacted", [])),
                        ),
                    )
                conn.commit()
        except Exception as exc:
            raise LedgerWriteError(f"Failed to write audit log: {exc}") from exc

    async def async_log_success_event(
        self, kwargs: dict[str, Any], response_obj: Any, start_time: Any, end_time: Any
    ) -> None:
        metadata = kwargs.get("litellm_params", {}).get("metadata", {}) or kwargs.get("metadata", {})
        usage = getattr(response_obj, "usage", None)
        prompt_tokens = getattr(usage, "prompt_tokens", 0) if usage else 0
        completion_tokens = getattr(usage, "completion_tokens", 0) if usage else 0
        total_cost = float(kwargs.get("response_cost", 0.0) or 0.0)

        await asyncio.to_thread(
            self.record_audit_event,
            {
                "department_code": metadata.get("department_code", "CC-DEFAULT-001"),
                "caller_id": metadata.get("user_id", "unknown"),
                "model": kwargs.get("model", "unknown"),
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "total_cost_usd": total_cost,
                "gateway_status": "ALLOWED",
                "pii_entities_redacted": metadata.get("pii_entities_redacted", []),
            },
        )

    async def async_log_failure_event(
        self, kwargs: dict[str, Any], response_obj: Any, start_time: Any, end_time: Any
    ) -> None:
        metadata = kwargs.get("litellm_params", {}).get("metadata", {}) or kwargs.get("metadata", {})
        status = metadata.get("gateway_status", "ERROR")
        if status not in ("BLOCKED_BUDGET", "BLOCKED_PII", "ERROR"):
            status = "ERROR"

        await asyncio.to_thread(
            self.record_audit_event,
            {
                "department_code": metadata.get("department_code", "CC-DEFAULT-001"),
                "caller_id": metadata.get("user_id", "unknown"),
                "model": kwargs.get("model", "unknown"),
                "prompt_tokens": 0,
                "completion_tokens": 0,
                "total_cost_usd": 0.0,
                "gateway_status": status,
                "pii_entities_redacted": metadata.get("pii_entities_redacted", []),
            },
        )


ledger_callback = LedgerCallback()
