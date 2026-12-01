import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  generateCostCentersSql,
  generateLiteLLMConfig,
  generateRecognizerFiles,
  generateSecrets,
  generateVirtualKeyCommands,
  previewRedaction,
  runPreflightChecks,
  validateConfig,
  writeEnvFile,
} from "../scripts/setup-wizard.mjs";

describe("Sovereign Onboarding Wizard (v1.1.0)", () => {
  it("generates distinct 48-char hex CSPRNG secrets", () => {
    const s1 = generateSecrets();
    const s2 = generateSecrets();
    assert.equal(s1.POSTGRES_PASSWORD.length, 48);
    assert.notEqual(s1.POSTGRES_PASSWORD, s2.POSTGRES_PASSWORD);
    assert.ok(s1.LITELLM_MASTER_KEY.startsWith("sk-sovereign-"));
  });

  it("rejects placeholder passwords and newline injection", () => {
    const errors = validateConfig({
      POSTGRES_USER: "sovereign_admin",
      POSTGRES_DB: "ai_governance_ledger",
      POSTGRES_PASSWORD: "change_me_strong_password",
      GATEWAY_DB_PASSWORD: "ok",
      CONSOLE_DB_PASSWORD: "ok",
      VERIFIER_DB_PASSWORD: "ok",
      WORKFLOWS_DB_PASSWORD: "ok",
      LITELLM_MASTER_KEY: "sk-live-key",
      CADDY_DOMAIN: "ai.client.com\nEVIL=1",
    });
    assert.ok(errors.some((e) => e.includes("placeholder")));
    assert.ok(errors.some((e) => e.includes("newline")));
  });

  it("writes .env with 0600 permissions", () => {
    const dir = mkdtempSync(join(tmpdir(), "sovereign-wizard-"));
    const envPath = join(dir, ".env");
    const secrets = generateSecrets();
    writeEnvFile(envPath, {
      POSTGRES_USER: "sovereign_admin",
      POSTGRES_DB: "ai_governance_ledger",
      CADDY_DOMAIN: "ai.client.com",
      ANCHOR_S3_LOCK_MODE: "COMPLIANCE",
      ANCHOR_S3_RETENTION_DAYS: "365",
      ...secrets,
    });

    const mode = statSync(envPath).mode & 0o777;
    assert.equal(mode, 0o600);
    const content = readFileSync(envPath, "utf-8");
    assert.ok(content.includes(`POSTGRES_PASSWORD=${secrets.POSTGRES_PASSWORD}`));
    assert.ok(content.includes("ANCHOR_S3_LOCK_MODE=COMPLIANCE"));
  });

  it("validates JWKS and rejects non-Slack webhook hosts in preflight checks", async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ keys: [{ kid: "k1", kty: "RSA" }] }),
    });
    const res = await runPreflightChecks(
      {
        jwksUrl: "https://idp.client.com/.well-known/jwks.json",
        slackWebhookUrl: "https://evil.example.com/hook",
      },
      mockFetch
    );
    assert.equal(res.jwks.ok, true);
    assert.equal(res.slack.ok, false);
    assert.ok(res.slack.detail.includes("hooks.slack.com"));
  });

  it("generates safe cost-center seed SQL and virtual key commands", () => {
    const centers = [
      { department_code: "CC-AE-FIN", department_name: "O'Connor Finance", region: "AE", monthly_budget_usd: 5000 },
    ];
    const sql = generateCostCentersSql(centers);
    assert.ok(sql.includes("'CC-AE-FIN'"));
    assert.ok(sql.includes("'O''Connor Finance'"));
    const cmds = generateVirtualKeyCommands(centers, "ai.client.com");
    assert.ok(cmds[0].includes("https://ai.client.com/key/generate"));
    assert.throws(() => generateCostCentersSql([{ department_code: "bad; DROP TABLE", department_name: "x", region: "AE", monthly_budget_usd: 1 }]));
  });

  it("generates toggled regional recognizer YAMLs and previews redaction", () => {
    const files = generateRecognizerFiles({ gcc: true, eu: false, us: true, threshold: 0.9 });
    assert.ok(files["gcc.yaml"].includes("GCC_EMIRATES_ID"));
    assert.equal(files["eu.yaml"], "recognizers: []\n");
    assert.ok(files["us.yaml"].includes("US_SSN"));

    const preview = previewRedaction("ID 784-1990-1234567-1 and SSN 123-45-6789", { gcc: true, eu: false, us: true });
    assert.equal(preview.redacted, "ID <GCC_EMIRATES_ID> and SSN <US_SSN>");
    assert.equal(preview.entities.length, 2);
  });

  it("generates litellm/config.yaml with fallback chain and mandatory Sovereign hooks", () => {
    const yaml = generateLiteLLMConfig([
      { model_name: "sovereign-gpt-4o", model: "openai/gpt-4o", api_key_env: "OPENAI_API_KEY" },
      { model_name: "sovereign-vpc-llama", model: "openai/llama-3", api_base: "http://vllm.internal:8000/v1" },
    ]);
    assert.ok(yaml.includes("sovereign-gpt-4o: [\"sovereign-vpc-llama\"]"));
    assert.ok(yaml.includes("gateway.redaction_hook.redaction_hook"));
    assert.ok(yaml.includes("gateway.budget_hook.budget_hook"));
    assert.ok(yaml.includes("gateway.ledger_callback.ledger_callback"));
  });
});
