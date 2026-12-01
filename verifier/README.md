# Ledger Verifier (`verifier`)

## Overview
Scheduled integrity verifier and external anchoring daemon that recomputes the SHA-256 hash chain across `ai_gateway_audit_log`, compares against previously anchored hashes, and persists head anchors to local JSONL and S3 Object Lock storage.

## Interface
- `[verify_ledger.py:compute_canonical_row_hash]` Computes SHA-256 hex digest over pipe-delimited canonical audit row fields.
- `[verify_ledger.py:verify_chain_rows]` Verifies linear hash chain across ordered audit rows, returning `(is_valid, first_broken_seq_id, head_row_hash)`.
- `[verify_ledger.py:read_last_anchor]` Reads the most recent JSONL anchor record from `Path`.
- `[verify_ledger.py:write_anchor]` Appends `{seq_id, row_hash, anchored_at}` to the local anchor file.
- `[verify_ledger.py:upload_s3_anchor]` Uploads head anchor JSON to `anchors/seq_{seq_id}.json` in S3 with optional Object Lock retention (`ANCHOR_S3_LOCK_MODE`, `ANCHOR_S3_RETENTION_DAYS`).
- `[verify_ledger.py:send_alert]` Posts tamper/anchor alerts to `SLACK_WEBHOOK_URL`.
- `[verify_ledger.py:run_verification]` Runs one verification and anchoring pass; returns `0` (valid/empty) or `1` (failure).
- `[verify_ledger.py:main]` Loops `run_verification()` every `VERIFY_INTERVAL_SECONDS` (default `300`), exiting non-zero on mismatch.

## Invariants
- `[verify_ledger.py:verify_chain_rows]` Genesis row must have `prev_hash == '0' * 64`; every subsequent row must link to the prior `row_hash` and match `compute_canonical_row_hash`.
- `[verify_ledger.py:run_verification]` Prior anchored `seq_id` must still exist in `ai_gateway_audit_log` with an identical `row_hash`; any mismatch or S3 upload error fails closed with return code `1`.
- `[verify_ledger.py:upload_s3_anchor]` Attaches `ObjectLockMode` and `ObjectLockRetainUntilDate` when mode is `'GOVERNANCE'` or `'COMPLIANCE'` and `retention_days > 0`.

## Side Effects
- `[verify_ledger.py:run_verification]` Connects to PostgreSQL via `DATABASE_URL` and queries `ai_gateway_audit_log` ordered by `seq_id ASC`.
- `[verify_ledger.py:write_anchor]` Creates parent directories and appends to `ANCHOR_STORE_PATH`.
- `[verify_ledger.py:upload_s3_anchor]` Calls `boto3.client("s3").put_object` against `ANCHOR_S3_BUCKET`.
- `[verify_ledger.py:send_alert]` Sends outbound HTTP `POST` (`timeout=5.0`) to `SLACK_WEBHOOK_URL`.

## Verification
- Run: `pytest tests/test_verifier.py`
