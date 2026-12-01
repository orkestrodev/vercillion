"""Unit tests for gateway.redaction_hook."""

from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest

from gateway.redaction_hook import PresidioUnavailableError, RedactionHook


@pytest.mark.asyncio
async def test_redaction_hook_replaces_emirates_id_and_logs_metadata():
    hook = RedactionHook(
        analyzer_url="http://analyzer:3000",
        anonymizer_url="http://anonymizer:3000",
    )

    analyze_resp = MagicMock()
    analyze_resp.raise_for_status = MagicMock()
    analyze_resp.json.return_value = [
        {"entity_type": "GCC_EMIRATES_ID", "start": 10, "end": 28, "score": 0.9}
    ]

    anon_resp = MagicMock()
    anon_resp.raise_for_status = MagicMock()
    anon_resp.json.return_value = {"text": "My ID is <GCC_EMIRATES_ID>"}

    mock_client = AsyncMock()
    mock_client.post = AsyncMock(side_effect=[analyze_resp, anon_resp])
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    data = {"messages": [{"role": "user", "content": "My ID is 784-1990-1234567-1"}]}

    with patch("gateway.redaction_hook.httpx.AsyncClient", return_value=mock_client):
        result = await hook.async_pre_call_hook(None, None, data, "completion")

    assert result["messages"][0]["content"] == "My ID is <GCC_EMIRATES_ID>"
    assert len(result["metadata"]["pii_entities_redacted"]) == 1
    assert result["metadata"]["pii_entities_redacted"][0]["entity_type"] == "GCC_EMIRATES_ID"


@pytest.mark.asyncio
async def test_redaction_hook_fails_closed_when_presidio_unreachable():
    hook = RedactionHook(
        analyzer_url="http://analyzer:3000",
        anonymizer_url="http://anonymizer:3000",
    )

    mock_client = AsyncMock()
    mock_client.post = AsyncMock(side_effect=httpx.ConnectError("Connection refused"))
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    data = {"messages": [{"role": "user", "content": "Sensitive prompt"}]}

    with (
        patch("gateway.redaction_hook.httpx.AsyncClient", return_value=mock_client),
        pytest.raises(PresidioUnavailableError),
    ):
        await hook.async_pre_call_hook(None, None, data, "completion")

    assert data["metadata"]["gateway_status"] == "BLOCKED_PII"
