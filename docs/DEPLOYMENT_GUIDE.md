# Sovereign AI Gateway — Client-Side Implementation & Deployment Guide

This guide provides a step-by-step runbook for deploying and onboarding the **Sovereign AI Gateway & FinOps Control Plane** inside a client's private cloud or on-premises regional network.

---

## 1. Prerequisites

### Host Requirements
- **OS:** Ubuntu 22.04 / 24.04 LTS (or RHEL 9 / Debian 12)
- **Compute:** Minimum 4 vCPU, 16 GB RAM, 100 GB SSD (Presidio NLP models require ~4–6 GB RAM)
- **Runtime:** Docker Engine `>= 24.0`, Docker Compose v2 (`docker compose version`), and Node.js `>= 22` (for the interactive Setup Wizard UI)
- **Network:**
  - Inbound TCP `80` and `443` allowed from corporate VPN/clients to the gateway host (only `caddy` publishes ports).
  - Outbound HTTPS `443` allowed to configured LLM providers, IdP JWKS endpoint, Slack webhook, and S3 anchor bucket.
  - DNS `A` record pointing your chosen domain (e.g., `ai-gateway.client.com`) to the host IP for automatic TLS 1.3 via Caddy.

### Client Accounts & Credentials Needed
- Identity Provider (Okta, Entra ID, Auth0, Keycloak) **JWKS URL**, **Issuer**, and **Audience** (with `role` claim set to `finops_approver`, `cfo`, or `admin` for approvers).
- External LLM provider API keys (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or private VPC endpoint keys).
- Write-Once Read-Many (WORM) S3 bucket with **Object Lock** enabled (AWS S3, MinIO, or sovereign S3-compatible storage).
- Slack Incoming Webhook URL for budget threshold and ledger tamper alerts.
- Optional: `GROQ_API_KEY` (voice intent parsing) and `COMPOSIO_API_KEY` (ERP/CRM tool execution).

---

## 2. Step 1 — Clone & Configure `.env`

```bash
git clone https://github.com/orkestrodev/vercillion.git
cd vercillion
```

### Option A: Interactive Client Onboarding Wizard UI *(Recommended)*
Launch the localhost-only onboarding wizard (`127.0.0.1:3099`) to generate CSPRNG secrets (`.env` with `0600` permissions), run live JWKS/Slack/Docker pre-flight checks, seed department cost centers (`db/init/006_seed_cost_centers.sql`), configure regional PII recognizers (`presidio/recognizers/*.yaml`) with live redaction preview, and generate `litellm/config.yaml`:

```bash
node scripts/setup-wizard.mjs
# Open http://127.0.0.1:3099 in your browser (or via SSH port-forward: ssh -L 3099:127.0.0.1:3099 user@host)
```

### Option B: Manual CLI Configuration
```bash
cp .env.example .env
chmod 600 .env
```

Generate strong random passwords for PostgreSQL and LiteLLM:

```bash
for var in POSTGRES_PASSWORD GATEWAY_DB_PASSWORD CONSOLE_DB_PASSWORD VERIFIER_DB_PASSWORD WORKFLOWS_DB_PASSWORD; do
  echo "${var}=$(openssl rand -hex 24)"
done
echo "LITELLM_MASTER_KEY=sk-sovereign-$(openssl rand -hex 24)"
```

Edit `.env` and populate every section:

```dotenv
# 1. PostgreSQL Admin & Least-Privilege Service Passwords (REQUIRED - ROTATE ALL)
POSTGRES_USER=sovereign_admin
POSTGRES_PASSWORD=<generated>
POSTGRES_DB=ai_governance_ledger

GATEWAY_DB_PASSWORD=<generated>
CONSOLE_DB_PASSWORD=<generated>
VERIFIER_DB_PASSWORD=<generated>
WORKFLOWS_DB_PASSWORD=<generated>

# 2. LiteLLM Proxy & Model Providers
LITELLM_MASTER_KEY=sk-sovereign-<generated>
OPENAI_API_KEY=sk-live-...
ANTHROPIC_API_KEY=sk-ant-...

# 3. Ingress TLS & Enterprise SSO/JWT (Caddy + Console)
CADDY_DOMAIN=ai-gateway.client.com
JWT_JWKS_URL=https://<client-idp>/.well-known/jwks.json
JWT_ISSUER=https://<client-idp>/
JWT_AUDIENCE=sovereign-ai-gateway
JWT_SECRET=

# 4. Voice & ERP/CRM Workflows (Optional)
GROQ_API_KEY=gsk_...
COMPOSIO_API_KEY=...
COMPOSIO_API_URL=https://backend.composio.dev/api/v2/actions/execute

# 5. Alerting & External S3 Object Lock Anchoring
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...
ANCHOR_S3_BUCKET=client-sovereign-ledger-anchors
ANCHOR_S3_LOCK_MODE=COMPLIANCE
ANCHOR_S3_RETENTION_DAYS=365
VERIFY_INTERVAL_SECONDS=300
```

> [!IMPORTANT]
> If deploying on an AWS EC2 instance, attach an IAM Instance Profile with `s3:PutObject` and `s3:PutObjectRetention` on `ANCHOR_S3_BUCKET` (no static AWS keys needed). For non-AWS hosts, pass `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and `AWS_DEFAULT_REGION` to `ledger-verifier`.

---

## 3. Step 2 — Staging Pre-Flight Verification (Stub LLM)

Before routing to paid external LLM providers, validate the full stack locally using `docker-compose.e2e.yml` (which routes LiteLLM to a local `stub-llm` container):

```bash
docker compose -f docker-compose.yml -f docker-compose.e2e.yml up -d --build
docker compose ps
```

Confirm all containers report `Up (healthy)` / `Up`:
- `sovereign_postgres`
- `sovereign_presidio_analyzer`
- `sovereign_presidio_anonymizer`
- `sovereign_litellm`
- `sovereign_ledger_verifier`
- `sovereign_console`
- `sovereign_workflows`
- `sovereign_caddy`

Tear down the staging volume cleanly before production launch:

```bash
docker compose -f docker-compose.yml -f docker-compose.e2e.yml down -v
```

---

## 4. Step 3 — Production Launch

Build and start the production stack on the isolated `sovereign_net` bridge network:

```bash
docker compose up -d --build
```

Verify container health and TLS ingress:

```bash
docker compose ps
curl -fsS https://ai-gateway.client.com/health
# Expected output: OK
```

---

## 5. Step 4 — Onboard Department Cost Centers & Virtual Keys

### 5.1 Register Cost Centers in PostgreSQL
> [!NOTE]
> If you configured cost centers in the Onboarding Wizard (`db/init/006_seed_cost_centers.sql`) before initial startup, they are already seeded automatically and you can skip to **5.2**.

Insert one row per department cost center (`CC-REGION-CODE` format) with its monthly USD budget ceiling and Slack alert threshold:

```bash
docker exec -i sovereign_postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" <<'SQL'
INSERT INTO department_cost_centers
  (department_code, department_name, region, monthly_budget_usd, alert_threshold_pct)
VALUES
  ('CC-AE-FIN', 'UAE Finance', 'AE', 5000.00, 80.00),
  ('CC-SA-OPS', 'KSA Operations', 'SA', 3500.00, 80.00),
  ('CC-EU-ENG', 'EU Engineering', 'EU', 10000.00, 85.00)
ON CONFLICT (department_code) DO NOTHING;
SQL
```

### 5.2 Issue One LiteLLM Virtual Key per Department
Use `LITELLM_MASTER_KEY` to generate a virtual key bound to each department's `team_id` (`department_code`):

```bash
curl -sS -X POST "https://ai-gateway.client.com/key/generate" \
  -H "Authorization: Bearer ${LITELLM_MASTER_KEY}" \
  -H "Content-Type: application/json" \
  -d '{
    "team_id": "CC-AE-FIN",
    "metadata": { "department_code": "CC-AE-FIN" },
    "models": ["sovereign-gpt-4o", "sovereign-claude-sonnet"]
  }'
```

Distribute the returned virtual key to the corresponding department's applications. Applications point their OpenAI-compatible SDK `base_url` to `https://ai-gateway.client.com/v1`.

---

## 6. Step 5 — Post-Deployment Security & Audit Verification

Run these four checks immediately after onboarding to confirm all controls are active:

1. **Least-Privilege Ledger Enforcement** (must fail with `permission denied` or `append-only`):
   ```bash
   docker exec -e PGPASSWORD="$GATEWAY_DB_PASSWORD" sovereign_postgres \
     psql -U gateway_writer_user -d "$POSTGRES_DB" \
     -c "DELETE FROM ai_gateway_audit_log;"
   ```
2. **Hash-Chain & S3 Anchor Verification** (must exit `0`):
   ```bash
   docker exec sovereign_ledger_verifier \
     python -c "from verify_ledger import run_verification; assert run_verification() == 0; print('LEDGER_VERIFIED')"
   ```
3. **Executive FinOps Summary API**:
   ```bash
   curl -fsS https://ai-gateway.client.com/api/summary
   ```
4. **Approvals Endpoint RBAC** (unauthenticated request must return `401`/`403`):
   ```bash
   curl -i -X POST https://ai-gateway.client.com/api/approvals \
     -H "Content-Type: application/json" \
     -d '{"workflowId":"wf-test","decision":"approve"}'
   ```

---

## 7. Step 6 — Day-2 Operations, Backups & Incident Response

- **Database Backups:** Schedule daily `pg_dump` backups of `ai_governance_ledger` to encrypted offsite storage:
  ```bash
  docker exec sovereign_postgres pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" | gzip > "backup_$(date +%F).sql.gz"
  ```
- **Updating Custom Presidio Recognizers:** Edit `presidio/recognizers/{gcc,eu,us}.yaml` and restart the analyzer:
  ```bash
  docker compose restart presidio-analyzer
  ```
- **Kong Gateway Swap & Tamper Incident Runbook:** See [docs/OPERATIONS.md](OPERATIONS.md).
