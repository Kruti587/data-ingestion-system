#!/bin/bash
# Starts the application on http://localhost:8080
cd "$(dirname "$0")/.."
exec java -jar backend/target/data-ingestion.jar "$@"
