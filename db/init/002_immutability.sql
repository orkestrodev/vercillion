-- 002_immutability.sql: Privileges, Immutability Triggers, and SHA-256 Hash Chaining

-- 1. Least-Privilege Grants
REVOKE ALL ON ai_gateway_audit_log FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON ai_gateway_audit_log FROM gateway_writer, console_reader, verifier;

GRANT SELECT, INSERT ON ai_gateway_audit_log TO gateway_writer;
GRANT USAGE, SELECT ON SEQUENCE ai_gateway_audit_log_seq_id_seq TO gateway_writer;
GRANT SELECT ON department_cost_centers TO gateway_writer;

GRANT SELECT ON ai_gateway_audit_log, department_cost_centers, currency_exchange_rates TO console_reader;
GRANT SELECT ON ai_gateway_audit_log TO verifier;

-- 2. Block UPDATE, DELETE, and TRUNCATE via Triggers
CREATE OR REPLACE FUNCTION fn_prevent_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'ai_gateway_audit_log is strictly append-only; % is prohibited', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_no_update_delete ON ai_gateway_audit_log;
CREATE TRIGGER trg_audit_no_update_delete
    BEFORE UPDATE OR DELETE ON ai_gateway_audit_log
    FOR EACH ROW
    EXECUTE FUNCTION fn_prevent_audit_mutation();

DROP TRIGGER IF EXISTS trg_audit_no_truncate ON ai_gateway_audit_log;
CREATE TRIGGER trg_audit_no_truncate
    BEFORE TRUNCATE ON ai_gateway_audit_log
    FOR EACH STATEMENT
    EXECUTE FUNCTION fn_prevent_audit_mutation();

-- 3. Hash-Chain Calculation Trigger (Advisory Lock Serialized)
CREATE OR REPLACE FUNCTION fn_compute_audit_row_hash()
RETURNS TRIGGER AS $$
DECLARE
    v_prev_hash CHAR(64);
    v_canonical TEXT;
BEGIN
    -- Serialize concurrent inserts to guarantee strict linear hash chain
    PERFORM pg_advisory_xact_lock(7391042);

    SELECT row_hash INTO v_prev_hash
    FROM ai_gateway_audit_log
    ORDER BY seq_id DESC
    LIMIT 1;

    NEW.prev_hash := COALESCE(v_prev_hash, repeat('0', 64));

    -- Canonical representation of row content
    v_canonical := CONCAT_WS('|',
        NEW.prev_hash,
        NEW.audit_id::text,
        to_char(NEW.request_timestamp AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        NEW.department_code,
        COALESCE(NEW.caller_id, ''),
        NEW.model,
        NEW.prompt_tokens::text,
        NEW.completion_tokens::text,
        trim(to_char(NEW.total_cost_usd, '999999999990.000000')),
        NEW.gateway_status,
        NEW.pii_entities_redacted::text
    );

    NEW.row_hash := encode(digest(v_canonical, 'sha256'), 'hex');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_compute_hash ON ai_gateway_audit_log;
CREATE TRIGGER trg_audit_compute_hash
    BEFORE INSERT ON ai_gateway_audit_log
    FOR EACH ROW
    EXECUTE FUNCTION fn_compute_audit_row_hash();
