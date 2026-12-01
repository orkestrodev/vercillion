import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  generateSecrets,
  validateConfig,
  writeEnvFile,
} from "../scripts/setup-wizard.mjs";

describe("Sovereign Setup Wizard", () => {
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
});
