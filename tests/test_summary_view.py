"""Tests for deterministic FinOps summary view SQL contract."""

from pathlib import Path


def test_summary_view_sql_matches_data_contract():
    sql = Path("db/init/003_views.sql").read_text(encoding="utf-8")
    expected_columns = [
        "cost_center_code",
        "mtd_spend_usd",
        "budget_utilization_pct",
        "total_requests",
        "pii_redactions_triggered",
        "over_budget_blocks",
    ]
    for col in expected_columns:
        assert col in sql, f"Missing required view column: {col}"

    assert "fn_convert_usd" in sql


def test_schema_seeds_pegged_currencies():
    schema_sql = Path("db/init/001_schema.sql").read_text(encoding="utf-8")
    assert "3.673000" in schema_sql
    assert "3.750000" in schema_sql
    assert "pgvector" in schema_sql or '"vector"' in schema_sql
