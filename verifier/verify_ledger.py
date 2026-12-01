"""Scheduled verifier and external anchor for ai_gateway_audit_log."""

import hashlib
import json
import os
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx


def compute_canonical_row_hash(
    prev_hash: str,
    audit_id: str,
    request_timestamp_utc: str,
    department_code: str,
    caller_id: str,
    model: str,
    prompt_tokens: int,
    completion_tokens: int,
    total_cost_usd: float,
    gateway_status: str,
    pii_entities_json: str,
) -> str:
    """Recompute the exact SHA-256 hash matching db/init/002_immutability.sql."""
    cost_str = f"{total_cost_usd:.6f}"
    canonical = "|".join(
        [
            prev_hash,
            audit_id,
            request_timestamp_utc,
            department_code,
            caller_id or "",
            model,
            str(prompt_tokens),
            str(completion_tokens),
            cost_str,
            gateway_status,
            pii_entities_json,
        ]
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def verify_chain_rows(rows: list[tuple[Any, ...]]) -> tuple[bool, int | None, str | None]:
    """
    Verify linear hash chain across ordered rows.
    Each row tuple: (seq_id, audit_id, ts_utc, dept, caller, model, p_tok, c_tok, cost, status, pii_json, prev_hash, row_hash)
    Returns (is_valid, first_broken_seq_id, head_row_hash).
    """
    expected_prev = "0" * 64
    head_hash: str | None = None

    for row in rows:
        (
            seq_id,
            audit_id,
            ts_utc,
            dept,
            caller,
            model,
            p_tok,
            c_tok,
            cost,
            status,
            pii_json,
            prev_hash,
            row_hash,
        ) = row

        if prev_hash != expected_prev:
            return False, int(seq_id), head_hash

        recomputed = compute_canonical_row_hash(
            prev_hash=prev_hash,
            audit_id=str(audit_id),
            request_timestamp_utc=str(ts_utc),
            department_code=str(dept),
            caller_id=str(caller or ""),
            model=str(model),
            prompt_tokens=int(p_tok),
            completion_tokens=int(c_tok),
            total_cost_usd=float(cost),
            gateway_status=str(status),
            pii_entities_json=pii_json if isinstance(pii_json, str) else json.dumps(pii_json),
        )
        if recomputed != row_hash:
            return False, int(seq_id), head_hash

        expected_prev = row_hash
        head_hash = row_hash

    return True, None, head_hash


def read_last_anchor(anchor_path: Path) -> dict[str, Any] | None:
    """Read the most recent anchor record from the local append-only anchor file."""
    if not anchor_path.exists():
        return None
    lines = [line.strip() for line in anchor_path.read_text(encoding="utf-8").splitlines() if line.strip()]
    if not lines:
        return None
    return json.loads(lines[-1])


def write_anchor(anchor_path: Path, seq_id: int, row_hash: str) -> None:
    """Append a new head anchor record."""
    anchor_path.parent.mkdir(parents=True, exist_ok=True)
    record = {"seq_id": seq_id, "row_hash": row_hash, "anchored_at": time.time()}
    with anchor_path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(record) + "\n")


def upload_s3_anchor(
    bucket: str,
    seq_id: int,
    row_hash: str,
    s3_client: Any = None,
    lock_mode: str | None = None,
    retention_days: int | None = None,
) -> None:
    """Upload head anchor to S3 Object Lock bucket. Fails closed on any error."""
    from datetime import UTC, datetime, timedelta

    if s3_client is None:
        import boto3

        s3_client = boto3.client("s3")
    key = f"anchors/seq_{seq_id}.json"
    body = json.dumps({"seq_id": seq_id, "row_hash": row_hash, "anchored_at": time.time()}).encode("utf-8")
    put_kwargs: dict[str, Any] = {
        "Bucket": bucket,
        "Key": key,
        "Body": body,
        "ContentType": "application/json",
    }
    mode = lock_mode if lock_mode is not None else os.getenv("ANCHOR_S3_LOCK_MODE", "GOVERNANCE")
    days = retention_days if retention_days is not None else int(os.getenv("ANCHOR_S3_RETENTION_DAYS", "365"))
    if mode in ("GOVERNANCE", "COMPLIANCE") and days > 0:
        put_kwargs["ObjectLockMode"] = mode
        put_kwargs["ObjectLockRetainUntilDate"] = datetime.now(UTC) + timedelta(days=days)
    s3_client.put_object(**put_kwargs)


def send_alert(message: str, slack_webhook_url: str = "") -> None:
    """Send a Slack alert on ledger verification or anchor failure."""
    url = slack_webhook_url or os.getenv("SLACK_WEBHOOK_URL", "")
    if not url or "T00000000" in url:
        return
    try:
        httpx.post(url, json={"text": f":rotating_light: *Ledger Verifier Alert*: {message}"}, timeout=5.0)
    except httpx.HTTPError:
        return


def run_verification(
    db_conn_factory: Callable[[], Any] | None = None,
    anchor_path: Path | None = None,
) -> int:
    """Run one verification pass. Returns 0 if valid, 1 if tampered or anchor mismatch."""
    anchor_file = anchor_path or Path(os.getenv("ANCHOR_STORE_PATH", "/var/lib/sovereign/anchors/ledger_anchor.jsonl"))

    if db_conn_factory is None:
        import psycopg

        dsn = os.getenv("DATABASE_URL")
        if not dsn:
            raise RuntimeError("DATABASE_URL is not configured")
        conn = psycopg.connect(dsn)
    else:
        conn = db_conn_factory()

    query = """
        SELECT
            seq_id,
            audit_id::text,
            to_char(request_timestamp AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
            department_code,
            COALESCE(caller_id, ''),
            model,
            prompt_tokens,
            completion_tokens,
            total_cost_usd,
            gateway_status,
            pii_entities_redacted::text,
            prev_hash,
            row_hash
        FROM ai_gateway_audit_log
        ORDER BY seq_id ASC;
    """
    with conn, conn.cursor() as cur:
        cur.execute(query)
        rows = cur.fetchall()

    if not rows:
        return 0

    is_valid, broken_seq_id, head_hash = verify_chain_rows(rows)
    if not is_valid:
        send_alert(f"Hash chain broken at seq_id={broken_seq_id}")
        return 1

    last_seq_id = int(rows[-1][0])
    last_anchor = read_last_anchor(anchor_file)
    if last_anchor is not None:
        anchored_seq = int(last_anchor["seq_id"])
        anchored_hash = str(last_anchor["row_hash"])
        # Verify the previously anchored row still has the exact same hash in DB
        matching = [r for r in rows if int(r[0]) == anchored_seq]
        if not matching or matching[0][12] != anchored_hash:
            send_alert(f"External anchor mismatch at seq_id={anchored_seq}")
            return 1

    if head_hash is not None:
        write_anchor(anchor_file, last_seq_id, head_hash)
        s3_bucket = os.getenv("ANCHOR_S3_BUCKET", "")
        if s3_bucket:
            try:
                upload_s3_anchor(s3_bucket, last_seq_id, head_hash)
            except Exception as exc:  # noqa: BLE001
                send_alert(f"External S3 anchor upload failed: {exc}")
                return 1

    return 0


def main() -> None:
    interval = int(os.getenv("VERIFY_INTERVAL_SECONDS", "300"))
    while True:
        code = run_verification()
        if code != 0:
            sys.exit(code)
        time.sleep(interval)


if __name__ == "__main__":
    main()
