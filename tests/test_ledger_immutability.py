"""Tests for SQL immutability definitions and LedgerCallback."""

from pathlib import Path
from unittest.mock import MagicMock

import pytest

from gateway.ledger_callback import LedgerCallback, LedgerWriteError


def test_immutability_sql_contains_required_protections():
    sql_path = Path("db/init/002_immutability.sql")
    content = sql_path.read_text(encoding="utf-8")
    assert "REVOKE UPDATE, DELETE, TRUNCATE ON ai_gateway_audit_log" in content
    assert "BEFORE UPDATE OR DELETE ON ai_gateway_audit_log" in content
    assert "BEFORE TRUNCATE ON ai_gateway_audit_log" in content
    assert "pg_advisory_xact_lock" in content
    assert "sha256" in content


def test_ledger_callback_raises_on_insert_failure():
    def broken_conn():
        raise RuntimeError("disk full")

    cb = LedgerCallback(db_conn_factory=broken_conn)
    with pytest.raises(LedgerWriteError):
        cb.record_audit_event({"department_code": "CC-AE-FIN", "model": "sovereign-gpt-4o"})


def test_ledger_callback_records_event_successfully():
    cur = MagicMock()
    cur.__enter__ = MagicMock(return_value=cur)
    cur.__exit__ = MagicMock(return_value=None)

    conn = MagicMock()
    conn.cursor.return_value = cur
    conn.__enter__ = MagicMock(return_value=conn)
    conn.__exit__ = MagicMock(return_value=None)

    cb = LedgerCallback(db_conn_factory=lambda: conn)
    cb.record_audit_event(
        {
            "department_code": "CC-AE-FIN",
            "caller_id": "user-1",
            "model": "sovereign-gpt-4o",
            "prompt_tokens": 10,
            "completion_tokens": 20,
            "total_cost_usd": 0.0015,
            "gateway_status": "ALLOWED",
            "pii_entities_redacted": [],
        }
    )
    assert cur.execute.called
    assert conn.commit.called
