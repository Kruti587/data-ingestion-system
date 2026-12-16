#!/bin/bash
# Creates the PostgreSQL role + database used by the application. Safe to run many times.
# Usage:  sudo ./db-setup.sh          (RHEL: runs psql as the postgres OS user)
#         ./db-setup.sh               (macOS/Homebrew or Windows Git-Bash: uses "psql -U postgres")
# Override names:  DB_NAME=... DB_USER=... DB_PASSWORD=... ./db-setup.sh
set -e
DB="${DB_NAME:-ingestion_db}"; USR="${DB_USER:-ingest_user}"; PASS="${DB_PASSWORD:-ingest_pass}"

run() {
  if [ "$(id -u)" = "0" ] && command -v runuser >/dev/null 2>&1; then
    runuser -u postgres -- psql -v ON_ERROR_STOP=1 -tAc "$1"
  else
    psql -U postgres -v ON_ERROR_STOP=1 -tAc "$1"
  fi
}

run "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='$USR') THEN CREATE ROLE $USR LOGIN PASSWORD '$PASS'; END IF; END \$\$;"
if [ -z "$(run "SELECT 1 FROM pg_database WHERE datname='$DB'")" ]; then
  run "CREATE DATABASE $DB OWNER $USR"
fi
echo "Database '$DB' and user '$USR' are ready. (Tables are created automatically when the application starts.)"
