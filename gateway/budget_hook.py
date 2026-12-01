"""LiteLLM pre-call hook for deterministic cost-center budget enforcement."""

import asyncio
import os
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx

try:
    from litellm.integrations.custom_logger import CustomLogger as _BaseLogger
except ImportError:  # pragma: no cover
    _BaseLogger = object


class BudgetExceededError(PermissionError):
    """Raised when a cost center exceeds its monthly budget (BLOCKED_BUDGET)."""

    def __init__(self, message: str, status: str = "BLOCKED_BUDGET") -> None:
        super().__init__(message)
        self.status = status


class BudgetHook(_BaseLogger):
    """Enforces monthly USD budgets per department cost center from PostgreSQL."""

    def __init__(
        self,
        db_conn_factory: Callable[[], Any] | None = None,
        slack_webhook_url: str | None = None,
    ) -> None:
        self.db_conn_factory = db_conn_factory
        self.slack_webhook_url = slack_webhook_url or os.getenv("SLACK_WEBHOOK_URL", "")
        self._alerted_periods: set[tuple[str, str]] = set()

    def _get_connection(self) -> Any:
        if self.db_conn_factory is not None:
            return self.db_conn_factory()
        import psycopg

        dsn = os.getenv("GATEWAY_LEDGER_DATABASE_URL") or os.getenv("DATABASE_URL")
        if not dsn:
            raise RuntimeError("GATEWAY_LEDGER_DATABASE_URL / DATABASE_URL is not configured")
        return psycopg.connect(dsn)

    def _fetch_budget_and_spend(self, department_code: str) -> tuple[float, float, float]:
        """Return (monthly_budget_usd, mtd_spend_usd, alert_threshold_pct)."""
        query = """
            SELECT
                dcc.monthly_budget_usd,
                COALESCE(SUM(
                    CASE
                        WHEN al.request_timestamp >= date_trunc('month', NOW())
                         AND al.gateway_status = 'ALLOWED'
                        THEN al.total_cost_usd
                        ELSE 0
                    END
                ), 0) AS mtd_spend_usd,
                dcc.alert_threshold_pct
            FROM department_cost_centers dcc
            LEFT JOIN ai_gateway_audit_log al
                ON dcc.department_code = al.department_code
            WHERE dcc.department_code = %s
            GROUP BY dcc.department_code, dcc.monthly_budget_usd, dcc.alert_threshold_pct;
        """
        with self._get_connection() as conn, conn.cursor() as cur:
            cur.execute(query, (department_code,))
            row = cur.fetchone()
            if row is None:
                raise ValueError(f"Unknown cost center: {department_code}")
            return float(row[0]), float(row[1]), float(row[2])

    async def _send_slack_alert(self, department_code: str, mtd_spend: float, budget: float, pct: float) -> None:
        if not self.slack_webhook_url or "T00000000" in self.slack_webhook_url:
            return
        payload = {
            "text": (
                f":warning: *Budget Alert* for `{department_code}`: "
                f"MTD spend `${mtd_spend:.2f}` has reached `{pct:.1f}%` of `${budget:.2f}` monthly ceiling."
            )
        }
        try:
            async with httpx.AsyncClient() as client:
                await client.post(self.slack_webhook_url, json=payload, timeout=3.0)
        except httpx.HTTPError:
            # Alerting failure must not crash an allowed request
            return

    async def async_pre_call_hook(
        self,
        user_api_key_dict: Any,
        cache: Any,
        data: dict[str, Any],
        call_type: str,
    ) -> dict[str, Any]:
        """Check department budget before allowing LLM call. Fail-closed on DB errors."""
        metadata = data.setdefault("metadata", {})
        department_code = metadata.get("department_code") or getattr(user_api_key_dict, "team_id", None) or "CC-DEFAULT-001"
        metadata["department_code"] = department_code

        try:
            budget_usd, mtd_spend_usd, alert_threshold_pct = await asyncio.to_thread(
                self._fetch_budget_and_spend, department_code
            )
        except Exception as exc:
            # Fail-closed: reject if budget cannot be read
            metadata["gateway_status"] = "BLOCKED_BUDGET"
            raise BudgetExceededError(
                f"BLOCKED_BUDGET: Unable to verify budget for {department_code}: {exc}"
            ) from exc

        if mtd_spend_usd >= budget_usd:
            metadata["gateway_status"] = "BLOCKED_BUDGET"
            raise BudgetExceededError(
                f"BLOCKED_BUDGET: {department_code} MTD spend ${mtd_spend_usd:.2f} >= ${budget_usd:.2f}"
            )

        utilization_pct = (mtd_spend_usd / budget_usd * 100.0) if budget_usd > 0 else 0.0
        if utilization_pct >= alert_threshold_pct:
            period_key = (department_code, datetime.now(UTC).strftime("%Y-%m"))
            if period_key not in self._alerted_periods:
                self._alerted_periods.add(period_key)
                await self._send_slack_alert(department_code, mtd_spend_usd, budget_usd, utilization_pct)

        metadata["gateway_status"] = "ALLOWED"
        return data


budget_hook = BudgetHook()
