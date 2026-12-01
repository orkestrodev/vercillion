# Sovereign AI Gateway — Operations & Hardening Guide

## 1. Mandatory Credential Rotation
> [!CAUTION]
> The default PostgreSQL credentials in `docker-compose.yml` and `.env.example` (`sovereign_admin` / `change_me_strong_password`) are public placeholders. You **MUST** rotate `POSTGRES_PASSWORD`, `LITELLM_MASTER_KEY`, and provider API keys in `.env` before loading any production or regulated data.

## 2. Environment Setup
1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Populate `JWT_JWKS_URL`, `JWT_ISSUER`, and `JWT_AUDIENCE` from your identity provider.
3. Start the stack:
   ```bash
   docker compose up -d --build
   ```

## 3. External Anchor Store Configuration
The `ledger-verifier` service validates the `ai_gateway_audit_log` SHA-256 hash chain on `VERIFY_INTERVAL_SECONDS` (default 300s) and writes the head `(seq_id, row_hash)` to `ANCHOR_STORE_PATH`. For production, mount `ANCHOR_STORE_PATH` to a write-once volume or configure `ANCHOR_S3_BUCKET` with S3 Object Lock (WORM).

## 4. Verifier Incident Response
If `ledger-verifier` exits non-zero and fires a Slack alert:
1. **Hash chain broken at `seq_id=X`**: A row was modified or deleted out-of-band. Snapshot the database immediately for forensic audit.
2. **External anchor mismatch**: A database superuser rewrote historical rows and recomputed the chain. Compare against the immutable anchor log.

## 5. Kong Gateway Swap Procedure
If your organization mandates Kong Gateway (e.g., for LDAP/AD integration):
1. Remove the `caddy` service from `docker-compose.yml`.
2. Add Kong Gateway on `sovereign_net` exposing ports `80`/`443`.
3. Configure Kong declarative routes for `/v1/*` -> `http://litellm:4000` with `rate-limiting` and `jwt` plugins enabled.
