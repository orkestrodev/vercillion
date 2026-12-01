-- 003_views.sql: Deterministic Financial Summary Views & Currency Conversion

CREATE OR REPLACE FUNCTION fn_convert_usd(p_amount_usd NUMERIC, p_target_currency CHAR(3))
RETURNS NUMERIC(14, 4) AS $$
DECLARE
    v_rate NUMERIC(14, 6);
BEGIN
    SELECT rate_per_usd INTO v_rate
    FROM currency_exchange_rates
    WHERE currency_code = UPPER(p_target_currency);

    IF v_rate IS NULL THEN
        RAISE EXCEPTION 'Unsupported currency code: %', p_target_currency;
    END IF;

    RETURN ROUND(p_amount_usd * v_rate, 4);
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE VIEW v_executive_ai_finops_summary AS
SELECT
    dcc.department_code AS cost_center_code,
    dcc.department_name,
    dcc.region,
    dcc.monthly_budget_usd,
    COALESCE(SUM(
        CASE
            WHEN al.request_timestamp >= date_trunc('month', NOW())
             AND al.gateway_status = 'ALLOWED'
            THEN al.total_cost_usd
            ELSE 0
        END
    ), 0.000000)::NUMERIC(14, 6) AS mtd_spend_usd,
    CASE
        WHEN dcc.monthly_budget_usd = 0 THEN 0.00
        ELSE ROUND(
            (COALESCE(SUM(
                CASE
                    WHEN al.request_timestamp >= date_trunc('month', NOW())
                     AND al.gateway_status = 'ALLOWED'
                    THEN al.total_cost_usd
                    ELSE 0
                END
            ), 0) / dcc.monthly_budget_usd) * 100.0, 2
        )
    END AS budget_utilization_pct,
    COUNT(al.seq_id) FILTER (
        WHERE al.request_timestamp >= date_trunc('month', NOW())
    ) AS total_requests,
    COALESCE(SUM(
        CASE
            WHEN al.request_timestamp >= date_trunc('month', NOW())
            THEN jsonb_array_length(al.pii_entities_redacted)
            ELSE 0
        END
    ), 0)::INTEGER AS pii_redactions_triggered,
    COUNT(al.seq_id) FILTER (
        WHERE al.request_timestamp >= date_trunc('month', NOW())
          AND al.gateway_status = 'BLOCKED_BUDGET'
    ) AS over_budget_blocks
FROM department_cost_centers dcc
LEFT JOIN ai_gateway_audit_log al
    ON dcc.department_code = al.department_code
GROUP BY
    dcc.department_code,
    dcc.department_name,
    dcc.region,
    dcc.monthly_budget_usd;

GRANT SELECT ON v_executive_ai_finops_summary TO console_reader;
GRANT EXECUTE ON FUNCTION fn_convert_usd(NUMERIC, CHAR) TO console_reader;
