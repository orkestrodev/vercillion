# Sovereign AI Gateway — Operations & Hardening Guide

## 1. Mandatory Credential Rotation
> [!CAUTION]
> The default PostgreSQL credentials in `docker-compose.yml` and `.env.example` (`sovereign_admin` / `change_me_strong_password` and per-service role passwords) are public placeholders. You **MUST** rotate `POSTGRES_PASSWORD`, `GATEWAY_DB_PASSWORD`, `CONSOLE_DB_PASSWORD`, `VERIFIER_DB_PASSWORD`, `WORKFLOWS_DB_PASSWORD`, `LITELLM_MASTER_KEY`, and provider API keys in `.env` before loading any production or regulated data.

## 2. Environment Setup & TLS Domain
1. Run the localhost-only onboarding wizard (`node scripts/setup-wizard.mjs` at `http://127.0.0.1:3099`) to generate rotated secrets (`.env` with `0600` permissions), run pre-flight checks, and configure recognizers/routing — or manually copy `.env.example` to `.env`.
2. Set `CADDY_DOMAIN` to your public hostname (e.g., `ai-gateway.client.com`) to enable automatic TLS 1.3 via Let's Encrypt.
3. Populate `JWT_JWKS_URL`, `JWT_ISSUER`, and `JWT_AUDIENCE` from your identity provider.
4. Start the stack (or pull pre-built release images from `ghcr.io/orkestrodev/vercillion/<service>`):
   ```bash
   docker compose up -d --build
   ```

## 3. Least-Privilege Database Roles
On initial volume creation, `db/init/005_login_roles.sh` provisions four least-privilege `LOGIN` users:
- `gateway_writer_user` (`INSERT, SELECT` on `ai_gateway_audit_log`, `SELECT` on `department_cost_centers`)
- `console_reader_user` (`SELECT` on `v_executive_ai_finops_summary`, `ai_gateway_audit_log`, `workflow_runs`)
- `verifier_user` (`SELECT` on `ai_gateway_audit_log`)
- `workflow_runner_user` (`SELECT, INSERT, UPDATE` on `workflow_runs`)

## 4. External S3 Object Lock Anchor Store
The `ledger-verifier` service validates the `ai_gateway_audit_log` SHA-256 hash chain on `VERIFY_INTERVAL_SECONDS` (default 300s), writes the head `(seq_id, row_hash)` to `ANCHOR_STORE_PATH`, and when `ANCHOR_S3_BUCKET` is set uploads the anchor with S3 Object Lock (`ANCHOR_S3_LOCK_MODE=GOVERNANCE|COMPLIANCE`, `ANCHOR_S3_RETENTION_DAYS=365`). S3 upload failures fail closed and trigger a Slack alert.

## 5. Verifier Incident Response
If `ledger-verifier` exits non-zero and fires a Slack alert:
1. **Hash chain broken at `seq_id=X`**: A row was modified or deleted out-of-band. Snapshot the database immediately for forensic audit.
2. **External anchor mismatch**: A database superuser rewrote historical rows and recomputed the chain. Compare against the immutable anchor log.

## 6. Local E2E Testing Without External Provider Keys
Use `docker-compose.e2e.yml` to route LiteLLM to a local OpenAI-compatible stub:
```bash
docker compose -f docker-compose.yml -f docker-compose.e2e.yml up -d --build
```

## 7. Kong Gateway Swap Procedure
If your organization mandates Kong Gateway (e.g., for LDAP/AD integration):
1. Remove the `caddy` service from `docker-compose.yml`.
2. Add Kong Gateway on `sovereign_net` exposing ports `80`/`443`.
3. Configure Kong declarative routes for `/v1/*` -> `http://litellm:4000` with `rate-limiting` and `jwt` plugins enabled.
