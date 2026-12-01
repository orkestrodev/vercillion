-- 004_workflows.sql: Persistent state for suspended Mastra ERP/CRM approval workflows

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'workflow_runner') THEN
        CREATE ROLE workflow_runner NOLOGIN;
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS workflow_runs (
    workflow_id VARCHAR(64) PRIMARY KEY,
    state VARCHAR(32) NOT NULL CHECK (
        state IN ('PARSED', 'VALIDATED', 'SUSPENDED_FOR_APPROVAL', 'EXECUTED', 'REJECTED')
    ),
    request_json JSONB NOT NULL,
    result_json JSONB,
    rejection_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workflow_runs_state ON workflow_runs (state);

GRANT SELECT, INSERT, UPDATE ON workflow_runs TO workflow_runner;
GRANT SELECT ON workflow_runs TO console_reader;
