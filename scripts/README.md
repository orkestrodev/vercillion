# Onboarding Scripts (`scripts`)

## Overview
Zero-dependency, localhost-only (`127.0.0.1:3099`) interactive Client Onboarding Wizard UI for generating rotated `.env` secrets, running pre-flight checks, seeding department cost centers, configuring regional PII recognizers, and generating `litellm/config.yaml`.

## Interface
- `[setup-wizard.mjs:generateSecrets]` Generates 48-char hex CSPRNG passwords for PostgreSQL/service roles and `sk-sovereign-...` `LITELLM_MASTER_KEY`.
- `[setup-wizard.mjs:validateConfig]` Validates required keys, rejects default placeholders and newline injection, and checks S3 Object Lock mode/retention days.
- `[setup-wizard.mjs:serializeEnv]` & `[setup-wizard.mjs:writeEnvFile]` Serializes and writes `.env` with `0600` permissions.
- `[setup-wizard.mjs:runPreflightChecks]` Verifies local `docker compose version`, validates `JWT_JWKS_URL` `keys[]`, and optionally pings `https://hooks.slack.com` webhooks.
- `[setup-wizard.mjs:generateCostCentersSql]` & `[setup-wizard.mjs:generateVirtualKeyCommands]` Generates SQL-escaped `db/init/006_seed_cost_centers.sql` and LiteLLM `/key/generate` curl commands.
- `[setup-wizard.mjs:generateRecognizerFiles]` & `[setup-wizard.mjs:previewRedaction]` Toggles GCC/EU/US Presidio recognizer YAMLs with custom score thresholds and previews redaction live.
- `[setup-wizard.mjs:generateLiteLLMConfig]` Generates `litellm/config.yaml` with fallback routing while preserving all three Sovereign gateway hooks.
- `[setup-wizard.mjs:createWizardServer]` Node `http.Server` exposing `GET /` and `POST /api/{generate,preflight,save,cost-centers,test-redaction,recognizers,litellm-config}`.

## Invariants
- `[setup-wizard.mjs:createWizardServer]` Always binds strictly to `127.0.0.1:${WIZARD_PORT:-3099}` when invoked as main module (never exposed on `0.0.0.0`).
- `[setup-wizard.mjs:writeEnvFile]` Enforces `0o600` file mode on `.env` and rejects any value containing `\r` or `\n` or default placeholder strings.
- `[setup-wizard.mjs:runPreflightChecks]` Restricts Slack webhook probes strictly to `https://hooks.slack.com` to prevent SSRF.
- `[setup-wizard.mjs:generateLiteLLMConfig]` Always preserves `gateway.redaction_hook.redaction_hook`, `gateway.budget_hook.budget_hook`, and `gateway.ledger_callback.ledger_callback`.

## Side Effects
- `[setup-wizard.mjs:writeEnvFile]` Writes `.env` (`chmod 600`).
- `[setup-wizard.mjs:createWizardServer]` Writes `db/init/006_seed_cost_centers.sql`, `presidio/recognizers/{gcc,eu,us}.yaml`, and `litellm/config.yaml` on user save actions; performs outbound HTTP checks on `/api/preflight`.

## Verification
- Run: `node --test tests/test_setup_wizard.mjs`
