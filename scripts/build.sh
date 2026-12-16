#!/bin/bash
# Builds the React UI into the Spring Boot jar. Needs internet the first time (npm + Maven downloads).
set -e
cd "$(dirname "$0")/.."
echo "[1/2] Building React front end ..."
(cd frontend && npm install && npm run build)
echo "[2/2] Building Spring Boot jar (runs unit tests) ..."
(cd backend && mvn -q clean package)
ls -lh backend/target/data-ingestion.jar
echo "Done. Start it with: scripts/run.sh"
