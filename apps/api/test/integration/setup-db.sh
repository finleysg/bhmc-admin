#!/usr/bin/env bash
# Creates the local integration-test database, empty. Each test run applies the API's migrations to
# it, then copies it to bhmc_1_test, bhmc_2_test, … (one per Jest worker), so gg may create those.
# Requires the docker compose mysql service to be running.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

DB=bhmc_test

docker compose exec -T mysql sh -c "mysql -uroot -p\"\$MYSQL_ROOT_PASSWORD\" 2>/dev/null" <<SQL
DROP DATABASE IF EXISTS \`$DB\`;
CREATE DATABASE \`$DB\` CHARACTER SET utf8mb4;
GRANT ALL PRIVILEGES ON \`$DB\`.* TO 'gg'@'%';
GRANT ALL PRIVILEGES ON \`bhmc\_%\_test\`.* TO 'gg'@'%';
SQL

echo "Integration database '$DB' is ready."
