# Sovereign AI Gateway & FinOps Control Plane

Self-hosted, single-host AI governance gateway enforcing pre-egress PII redaction, deterministic department budget controls, and an append-only hash-chained PostgreSQL audit ledger.

## Phase 1 Architecture
- **Ingress (`caddy`)**: TLS termination, per-key rate limiting, and JWKS JWT validation.
- **Edge Privacy (`presidio-analyzer`, `presidio-anonymizer`)**: Regional recognizers for GCC (Emirates ID, Saudi National ID), EU (IBAN, National ID), and US (SSN).
- **AI Proxy (`litellm`)**: Fail-closed pre-call hooks (`redaction_hook.py`, `budget_hook.py`) and immutable audit logging (`ledger_callback.py`).
- **Ledger (`postgres`)**: PostgreSQL 16 with `pgvector`, `pgcrypto`, `UPDATE`/`DELETE`/`TRUNCATE` triggers, and advisory-locked SHA-256 hash chaining.
- **Verifier (`ledger-verifier`)**: Scheduled hash-chain verification and external head-hash anchoring.

## Quickstart & Deployment
- **Step-by-Step Client Deployment:** [docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md)
- **Operations & Incident Runbook:** [docs/OPERATIONS.md](docs/OPERATIONS.md)

```bash
cp .env.example .env
# Edit .env with strong credentials and provider keys
docker compose up -d --build
```
