"""End-to-end integration test simulating full Phase 1 gateway pipeline."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from gateway.budget_hook import BudgetHook
from gateway.ledger_callback import LedgerCallback
from gateway.redaction_hook import RedactionHook


@pytest.mark.asyncio
async def test_e2e_redaction_budget_and_ledger_flow():
    # 1. Setup RedactionHook (mock Presidio)
    redaction = RedactionHook(analyzer_url="http://analyzer:3000", anonymizer_url="http://anonymizer:3000")
    analyze_resp = MagicMock()
    analyze_resp.raise_for_status = MagicMock()
    analyze_resp.json.return_value = [{"entity_type": "GCC_EMIRATES_ID", "start": 12, "end": 30, "score": 0.9}]

    anon_resp = MagicMock()
    anon_resp.raise_for_status = MagicMock()
    anon_resp.json.return_value = {"text": "Emirates ID <GCC_EMIRATES_ID>"}

    mock_client = AsyncMock()
    mock_client.post = AsyncMock(side_effect=[analyze_resp, anon_resp])
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    # 2. Setup BudgetHook & LedgerCallback (mock DB)
    cur = MagicMock()
    cur.fetchone.return_value = (500.0, 100.0, 80.0)
    cur.__enter__ = MagicMock(return_value=cur)
    cur.__exit__ = MagicMock(return_value=None)

    conn = MagicMock()
    conn.cursor.return_value = cur
    conn.__enter__ = MagicMock(return_value=conn)
    conn.__exit__ = MagicMock(return_value=None)

    budget = BudgetHook(db_conn_factory=lambda: conn)
    ledger = LedgerCallback(db_conn_factory=lambda: conn)

    # 3. Execute Pipeline
    payload = {
        "model": "sovereign-gpt-4o",
        "messages": [{"role": "user", "content": "Emirates ID 784-1990-1234567-1"}],
        "metadata": {"department_code": "CC-AE-FIN", "user_id": "analyst-1"},
    }

    with patch("gateway.redaction_hook.httpx.AsyncClient", return_value=mock_client):
        payload = await redaction.async_pre_call_hook(None, None, payload, "completion")

    payload = await budget.async_pre_call_hook(None, None, payload, "completion")

    # Verify prompt is scrubbed before reaching stub provider
    assert "784-1990-1234567-1" not in payload["messages"][0]["content"]
    assert payload["metadata"]["gateway_status"] == "ALLOWED"

    # Simulate provider response and ledger callback
    mock_resp = MagicMock()
    mock_resp.usage.prompt_tokens = 15
    mock_resp.usage.completion_tokens = 25
    await ledger.async_log_success_event(
        {"model": "sovereign-gpt-4o", "metadata": payload["metadata"], "response_cost": 0.002},
        mock_resp,
        None,
        None,
    )
    assert conn.commit.called
