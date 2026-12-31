-- Centralised database schema for the Data Ingestion System (idempotent)

CREATE TABLE IF NOT EXISTS ingestion_job (
    id                BIGSERIAL PRIMARY KEY,
    source_name       VARCHAR(500) NOT NULL,
    source_type       VARCHAR(20)  NOT NULL,          -- CSV, EXCEL, JSON, TXT, PDF, DATABASE, API
    status            VARCHAR(30)  NOT NULL,          -- RECEIVED, PROCESSING, COMPLETED, COMPLETED_WITH_ERRORS, FAILED
    total_records     INT NOT NULL DEFAULT 0,
    loaded_records    INT NOT NULL DEFAULT 0,
    failed_records    INT NOT NULL DEFAULT 0,
    duplicate_records INT NOT NULL DEFAULT 0,
    missing_filled    INT NOT NULL DEFAULT 0,
    message           TEXT,
    started_at        TIMESTAMP NOT NULL DEFAULT now(),
    finished_at       TIMESTAMP
);
ALTER TABLE ingestion_job ADD COLUMN IF NOT EXISTS file_hash VARCHAR(64);
ALTER TABLE ingestion_job ADD COLUMN IF NOT EXISTS uploaded_by VARCHAR(100);
CREATE INDEX IF NOT EXISTS idx_job_hash ON ingestion_job(file_hash);

CREATE TABLE IF NOT EXISTS ingestion_log (
    id        BIGSERIAL PRIMARY KEY,
    job_id    BIGINT NOT NULL REFERENCES ingestion_job(id) ON DELETE CASCADE,
    level     VARCHAR(10) NOT NULL,                   -- INFO, WARN, ERROR
    stage     VARCHAR(20) NOT NULL,                   -- EXTRACT, VALIDATE, CLEAN, TRANSFORM, LOAD, REPORT
    message   TEXT NOT NULL,
    logged_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_log_job ON ingestion_log(job_id);

CREATE TABLE IF NOT EXISTS failed_record (
    id           BIGSERIAL PRIMARY KEY,
    job_id       BIGINT NOT NULL REFERENCES ingestion_job(id) ON DELETE CASCADE,
    row_no       INT NOT NULL,
    raw_data     TEXT,
    error_reason TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_failed_job ON failed_record(job_id);

-- Target table: the cleaned, transformed data
CREATE TABLE IF NOT EXISTS customer_data (
    id          BIGSERIAL PRIMARY KEY,
    customer_id VARCHAR(50)  NOT NULL UNIQUE,
    full_name   VARCHAR(200) NOT NULL,
    email       VARCHAR(200) NOT NULL,
    phone       VARCHAR(20),
    city        VARCHAR(100) NOT NULL,
    amount      NUMERIC(14,2) NOT NULL DEFAULT 0,
    order_date  DATE,
    source_type VARCHAR(20)  NOT NULL,
    job_id      BIGINT REFERENCES ingestion_job(id) ON DELETE SET NULL,
    loaded_at   TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customer_job ON customer_data(job_id);

CREATE TABLE IF NOT EXISTS app_user (
    id            BIGSERIAL PRIMARY KEY,
    username      VARCHAR(100) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role          VARCHAR(30)  NOT NULL DEFAULT 'ADMIN',
    created_at    TIMESTAMP NOT NULL DEFAULT now()
);

-- Flexible target table for any non-customer dataset (JSON, CSV, Excel, TXT, PDF, DB, API)
CREATE TABLE IF NOT EXISTS ingested_record (
    id          BIGSERIAL PRIMARY KEY,
    job_id      BIGINT NOT NULL REFERENCES ingestion_job(id) ON DELETE CASCADE,
    source_type VARCHAR(20) NOT NULL,
    record_key  VARCHAR(255),
    payload     JSONB NOT NULL,
    loaded_at   TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ingested_job ON ingested_record(job_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ingested_key ON ingested_record(record_key) WHERE record_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS audit_log (
    id         BIGSERIAL PRIMARY KEY,
    username   VARCHAR(100) NOT NULL,
    role       VARCHAR(30)  NOT NULL,
    action     VARCHAR(50)  NOT NULL,
    target     VARCHAR(300),
    details    TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
