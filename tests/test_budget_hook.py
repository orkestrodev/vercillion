"""Unit tests for gateway.budget_hook."""

from unittest.mock import MagicMock

import pytest

from gateway.budget_hook import BudgetExceededError, BudgetHook


def _make_mock_conn(row):
    cur = MagicMock()
    cur.fetchone.return_value = row
    cur.__enter__ = MagicMock(return_value=cur)
    cur.__exit__ = MagicMock(return_value=None)

    conn = MagicMock()
    conn.cursor.return_value = cur
    conn.__enter__ = MagicMock(return_value=conn)
    conn.__exit__ = MagicMock(return_value=None)
    return conn


@pytest.mark.asyncio
async def test_budget_hook_allows_under_budget():
    conn = _make_mock_conn((1000.0, 250.0, 80.0))
    hook = BudgetHook(db_conn_factory=lambda: conn)
    data = {"metadata": {"department_code": "CC-AE-FIN"}}

    result = await hook.async_pre_call_hook(None, None, data, "completion")
    assert result["metadata"]["gateway_status"] == "ALLOWED"


@pytest.mark.asyncio
async def test_budget_hook_blocks_when_over_budget():
    conn = _make_mock_conn((1000.0, 1000.0, 80.0))
    hook = BudgetHook(db_conn_factory=lambda: conn)
    data = {"metadata": {"department_code": "CC-AE-FIN"}}

    with pytest.raises(BudgetExceededError) as exc_info:
        await hook.async_pre_call_hook(None, None, data, "completion")

    assert exc_info.value.status == "BLOCKED_BUDGET"
    assert data["metadata"]["gateway_status"] == "BLOCKED_BUDGET"


@pytest.mark.asyncio
async def test_budget_hook_fails_closed_on_db_error():
    def broken_conn():
        raise RuntimeError("DB connection lost")

    hook = BudgetHook(db_conn_factory=broken_conn)
    data = {"metadata": {"department_code": "CC-AE-FIN"}}

    with pytest.raises(BudgetExceededError) as exc_info:
        await hook.async_pre_call_hook(None, None, data, "completion")

    assert exc_info.value.status == "BLOCKED_BUDGET"
    assert data["metadata"]["gateway_status"] == "BLOCKED_BUDGET"
