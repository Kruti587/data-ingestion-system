@echo off
REM Creates PostgreSQL user and database on Windows (safe to run multiple times)
set DB_NAME=ingestion_db
set DB_USER=ingest_user
set DB_PASS=ingest_pass

echo Creating PostgreSQL role %DB_USER% and database %DB_NAME% ...
psql -U postgres -v ON_ERROR_STOP=1 -c "DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='%DB_USER%') THEN CREATE ROLE %DB_USER% LOGIN PASSWORD '%DB_PASS%'; END IF; END $$;"
psql -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='%DB_NAME%'" | findstr /r "^1$" >nul
if errorlevel 1 (
    psql -U postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE %DB_NAME% OWNER %DB_USER%;"
)
echo Done. Database %DB_NAME% is ready.
pause
