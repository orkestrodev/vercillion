#!/bin/bash
set -euo pipefail

# 005_login_roles.sh: Create least-privilege LOGIN users for each container service

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    DO \$\$
    BEGIN
        IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'gateway_writer_user') THEN
            CREATE ROLE gateway_writer_user LOGIN PASSWORD '${GATEWAY_DB_PASSWORD:-change_me_gateway_pw}';
        END IF;
        IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'console_reader_user') THEN
            CREATE ROLE console_reader_user LOGIN PASSWORD '${CONSOLE_DB_PASSWORD:-change_me_console_pw}';
        END IF;
        IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'verifier_user') THEN
            CREATE ROLE verifier_user LOGIN PASSWORD '${VERIFIER_DB_PASSWORD:-change_me_verifier_pw}';
        END IF;
        IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'workflow_runner_user') THEN
            CREATE ROLE workflow_runner_user LOGIN PASSWORD '${WORKFLOWS_DB_PASSWORD:-change_me_workflows_pw}';
        END IF;
    END
    \$\$;

    GRANT gateway_writer TO gateway_writer_user;
    GRANT console_reader TO console_reader_user;
    GRANT verifier TO verifier_user;
    GRANT workflow_runner TO workflow_runner_user;
EOSQL
