-- 001_schema.sql: Extensions, Core Tables, Indexes, and Roles

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- Roles for least-privilege access
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'gateway_writer') THEN
        CREATE ROLE gateway_writer NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'console_reader') THEN
        CREATE ROLE console_reader NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'verifier') THEN
        CREATE ROLE verifier NOLOGIN;
    END IF;
END
$$;

-- Department Cost Centers
CREATE TABLE IF NOT EXISTS department_cost_centers (
    department_code VARCHAR(64) PRIMARY KEY, -- Format: CC-REGION-CODE
    department_name VARCHAR(255) NOT NULL,
    region VARCHAR(32) NOT NULL,
    monthly_budget_usd NUMERIC(14, 4) NOT NULL CHECK (monthly_budget_usd >= 0),
    alert_threshold_pct NUMERIC(5, 2) NOT NULL DEFAULT 80.00,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Deterministic Currency Exchange Rates (USD base)
CREATE TABLE IF NOT EXISTS currency_exchange_rates (
    currency_code CHAR(3) PRIMARY KEY,
    rate_per_usd NUMERIC(14, 6) NOT NULL CHECK (rate_per_usd > 0),
    is_pegged BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed fixed pegs from Master Specification
INSERT INTO currency_exchange_rates (currency_code, rate_per_usd, is_pegged)
VALUES
    ('USD', 1.000000, TRUE),
    ('AED', 3.673000, TRUE),
    ('SAR', 3.750000, TRUE)
ON CONFLICT (currency_code) DO NOTHING;

-- Immutable Append-Only Audit Log
CREATE TABLE IF NOT EXISTS ai_gateway_audit_log (
    seq_id BIGSERIAL PRIMARY KEY,
    audit_id UUID NOT NULL DEFAULT uuid_generate_v4() UNIQUE,
    request_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    department_code VARCHAR(64) NOT NULL REFERENCES department_cost_centers(department_code),
    caller_id VARCHAR(255),
    model VARCHAR(128) NOT NULL,
    prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
    completion_tokens INTEGER NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
    total_cost_usd NUMERIC(14, 6) NOT NULL DEFAULT 0.000000 CHECK (total_cost_usd >= 0),
    gateway_status VARCHAR(32) NOT NULL CHECK (gateway_status IN ('ALLOWED', 'BLOCKED_BUDGET', 'BLOCKED_PII', 'ERROR')),
    pii_entities_redacted JSONB NOT NULL DEFAULT '[]'::jsonb,
    prev_hash CHAR(64),
    row_hash CHAR(64) NOT NULL
);

-- Indexes for fast MTD spend aggregation and hash-chain verification
CREATE INDEX IF NOT EXISTS idx_audit_dept_ts ON ai_gateway_audit_log (department_code, request_timestamp);
CREATE INDEX IF NOT EXISTS idx_audit_row_hash ON ai_gateway_audit_log (row_hash);
CREATE INDEX IF NOT EXISTS idx_audit_status ON ai_gateway_audit_log (gateway_status);
