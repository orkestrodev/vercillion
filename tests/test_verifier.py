"""Unit tests for verifier.verify_ledger."""

from unittest.mock import MagicMock

from verifier.verify_ledger import (
    compute_canonical_row_hash,
    run_verification,
    verify_chain_rows,
    write_anchor,
)


def _build_valid_rows():
    prev = "0" * 64
    h1 = compute_canonical_row_hash(
        prev, "uuid-1", "2026-11-30T10:00:00.000000Z", "CC-AE-FIN", "u1", "gpt-4o", 10, 20, 0.01, "ALLOWED", "[]"
    )
    r1 = (1, "uuid-1", "2026-11-30T10:00:00.000000Z", "CC-AE-FIN", "u1", "gpt-4o", 10, 20, 0.01, "ALLOWED", "[]", prev, h1)

    h2 = compute_canonical_row_hash(
        h1, "uuid-2", "2026-11-30T10:01:00.000000Z", "CC-AE-FIN", "u2", "gpt-4o", 5, 5, 0.005, "ALLOWED", "[]"
    )
    r2 = (2, "uuid-2", "2026-11-30T10:01:00.000000Z", "CC-AE-FIN", "u2", "gpt-4o", 5, 5, 0.005, "ALLOWED", "[]", h1, h2)
    return [r1, r2], h2


def test_verify_chain_rows_valid():
    rows, head = _build_valid_rows()
    ok, broken_id, out_head = verify_chain_rows(rows)
    assert ok is True
    assert broken_id is None
    assert out_head == head


def test_verify_chain_rows_detects_tampered_row():
    rows, _ = _build_valid_rows()
    # Tamper with total_cost_usd in row 2
    r2 = list(rows[1])
    r2[8] = 999.0
    rows[1] = tuple(r2)

    ok, broken_id, _ = verify_chain_rows(rows)
    assert ok is False
    assert broken_id == 2


def test_run_verification_detects_anchor_mismatch(tmp_path):
    rows, _ = _build_valid_rows()
    anchor_file = tmp_path / "anchor.jsonl"
    # Write a different hash for seq_id=1 to simulate superuser chain rewrite
    write_anchor(anchor_file, 1, "f" * 64)

    cur = MagicMock()
    cur.fetchall.return_value = rows
    cur.__enter__ = MagicMock(return_value=cur)
    cur.__exit__ = MagicMock(return_value=None)

    conn = MagicMock()
    conn.cursor.return_value = cur
    conn.__enter__ = MagicMock(return_value=conn)
    conn.__exit__ = MagicMock(return_value=None)

    exit_code = run_verification(db_conn_factory=lambda: conn, anchor_path=anchor_file)
    assert exit_code == 1


def test_upload_s3_anchor_calls_put_object():
    from verifier.verify_ledger import upload_s3_anchor

    mock_s3 = MagicMock()
    upload_s3_anchor("sovereign-anchors", 42, "a" * 64, s3_client=mock_s3, lock_mode="GOVERNANCE", retention_days=365)
    assert mock_s3.put_object.called
    kwargs = mock_s3.put_object.call_args.kwargs
    assert kwargs["Bucket"] == "sovereign-anchors"
    assert kwargs["Key"] == "anchors/seq_42.json"
    assert kwargs["ObjectLockMode"] == "GOVERNANCE"
    assert "ObjectLockRetainUntilDate" in kwargs
