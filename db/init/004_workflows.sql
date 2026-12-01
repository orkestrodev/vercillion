-- 004_workflows.sql: Persistent state for suspended Mastra ERP/CRM approval workflows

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
