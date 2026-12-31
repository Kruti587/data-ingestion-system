package com.ingest.repo;

import com.ingest.core.RecordProcessor.Customer;
import org.springframework.jdbc.core.BatchPreparedStatementSetter;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Date;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Types;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** All database access for jobs, logs, failed records and the target table. */
@Repository
public class JobRepository {
    private static final int CHUNK = 500;
    private static final String INSERT_CUSTOMER =
            "INSERT INTO customer_data(customer_id, full_name, email, phone, city, amount, order_date, source_type, job_id) "
          + "VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (customer_id) DO NOTHING";

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;

    public JobRepository(JdbcTemplate jdbc, NamedParameterJdbcTemplate named) {
        this.jdbc = jdbc;
        this.named = named;
    }

    public long createJob(String sourceName, String sourceType) {
        return createJob(sourceName, sourceType, null, "system");
    }

    public long createJob(String sourceName, String sourceType, String fileHash, String uploadedBy) {
        String name = sourceName.length() > 500 ? sourceName.substring(0, 500) : sourceName;
        Long id = jdbc.queryForObject(
                "INSERT INTO ingestion_job(source_name, source_type, status, file_hash, uploaded_by) "
              + "VALUES (?,?, 'RECEIVED', ?, ?) RETURNING id",
                Long.class, name, sourceType, fileHash, uploadedBy);
        return id == null ? -1 : id;
    }

    public List<java.util.Map<String, Object>> findDuplicateJobsByHash(String fileHash) {
        if (fileHash == null || fileHash.isBlank()) return List.of();
        return jdbc.queryForList(
                "SELECT id, source_name, status, started_at FROM ingestion_job "
              + "WHERE file_hash = ? AND status NOT IN ('FAILED', 'ROLLED_BACK') ORDER BY id DESC LIMIT 1",
                fileHash);
    }

    @Transactional
    public int rollbackJob(long jobId) {
        int removedGeneric = jdbc.update("DELETE FROM ingested_record WHERE job_id = ?", jobId);
        int removedCust = jdbc.update("DELETE FROM customer_data WHERE job_id = ?", jobId);
        int totalRemoved = removedGeneric + removedCust;
        jdbc.update("UPDATE ingestion_job SET status = 'ROLLED_BACK', loaded_records = 0, "
                  + "message = COALESCE(message, '') || ' [Rolled back ' || ? || ' record(s)]', "
                  + "finished_at = COALESCE(finished_at, now()) WHERE id = ?",
                totalRemoved, jobId);
        log(jobId, "WARN", "LOAD", "Batch rolled back: removed " + totalRemoved + " record(s) from database");
        return totalRemoved;
    }

    public int updateGenericRecord(long recordId, String payloadJson) {
        return jdbc.update("UPDATE ingested_record SET payload = ?::jsonb WHERE id = ?", payloadJson, recordId);
    }

    public int deleteGenericRecord(long recordId) {
        return jdbc.update("DELETE FROM ingested_record WHERE id = ?", recordId);
    }

    public int deleteColumn(long jobId, String columnName) {
        if (jobId > 0) {
            return jdbc.update("UPDATE ingested_record SET payload = payload - ? WHERE job_id = ?", columnName, jobId);
        }
        return jdbc.update("UPDATE ingested_record SET payload = payload - ?", columnName);
    }

    public void deleteFailedRow(long jobId, int rowNo) {
        jdbc.update("DELETE FROM failed_record WHERE job_id = ? AND row_no = ?", jobId, rowNo);
    }

    public void updateJobAfterRetry(long jobId, int addedLoaded, int addedDups, int remainingFailed) {
        String status = remainingFailed > 0 ? "COMPLETED_WITH_ERRORS" : "COMPLETED";
        jdbc.update("UPDATE ingestion_job SET loaded_records = loaded_records + ?, "
                  + "duplicate_records = duplicate_records + ?, failed_records = ?, status = ? WHERE id = ?",
                addedLoaded, addedDups, remainingFailed, status, jobId);
    }

    public void setStatus(long jobId, String status, String message) {
        jdbc.update("UPDATE ingestion_job SET status=?, message=? WHERE id=?", status, message, jobId);
    }

    public void finishJob(long jobId, String status, int total, int loaded, int failed, int duplicates,
                          int missingFilled, String message) {
        jdbc.update("UPDATE ingestion_job SET status=?, total_records=?, loaded_records=?, failed_records=?, "
                  + "duplicate_records=?, missing_filled=?, message=?, finished_at=now() WHERE id=?",
                status, total, loaded, failed, duplicates, missingFilled, message, jobId);
    }

    public void log(long jobId, String level, String stage, String message) {
        jdbc.update("INSERT INTO ingestion_log(job_id, level, stage, message) VALUES (?,?,?,?)",
                jobId, level, stage, message);
    }

    /** Each element: {rowNo(Integer), rawData(String), reason(String)}. */
    public void saveFailed(long jobId, List<Object[]> rows) {
        if (rows.isEmpty()) return;
        jdbc.batchUpdate("INSERT INTO failed_record(job_id, row_no, raw_data, error_reason) VALUES (?,?,?,?)",
                new BatchPreparedStatementSetter() {
                    public void setValues(PreparedStatement ps, int i) throws SQLException {
                        Object[] r = rows.get(i);
                        ps.setLong(1, jobId);
                        ps.setInt(2, (Integer) r[0]);
                        ps.setString(3, (String) r[1]);
                        ps.setString(4, (String) r[2]);
                    }
                    public int getBatchSize() { return rows.size(); }
                });
    }

    /**
     * LOAD step. Runs in ONE transaction (all-or-nothing per job).
     * Records whose customer_id already exists are skipped (duplicates against the database).
     * @return number of rows actually inserted
     */
    @Transactional
    public int loadCustomers(long jobId, String sourceType, List<Customer> list) {
        int inserted = 0;
        for (int from = 0; from < list.size(); from += CHUNK) {
            List<Customer> chunk = list.subList(from, Math.min(list.size(), from + CHUNK));
            List<String> ids = chunk.stream().map(Customer::customerId).toList();
            Set<String> existing = new HashSet<>(named.queryForList(
                    "SELECT customer_id FROM customer_data WHERE customer_id IN (:ids)",
                    new MapSqlParameterSource("ids", ids), String.class));
            List<Customer> fresh = chunk.stream().filter(c -> !existing.contains(c.customerId())).toList();
            if (fresh.isEmpty()) continue;
            int[] res = jdbc.batchUpdate(INSERT_CUSTOMER, new BatchPreparedStatementSetter() {
                public void setValues(PreparedStatement ps, int i) throws SQLException {
                    Customer c = fresh.get(i);
                    ps.setString(1, c.customerId());
                    ps.setString(2, c.fullName());
                    ps.setString(3, c.email());
                    if (c.phone() == null) ps.setNull(4, Types.VARCHAR); else ps.setString(4, c.phone());
                    ps.setString(5, c.city());
                    ps.setBigDecimal(6, c.amount());
                    if (c.orderDate() == null) ps.setNull(7, Types.DATE); else ps.setDate(7, Date.valueOf(c.orderDate()));
                    ps.setString(8, sourceType);
                    ps.setLong(9, jobId);
                }
                public int getBatchSize() { return fresh.size(); }
            });
            for (int r : res) if (r > 0 || r == Statement.SUCCESS_NO_INFO) inserted++;
        }
        return inserted;
    }

    /**
     * Generic LOAD step for arbitrary schemas (JSON, CSV, Excel, TXT, PDF, DB, API).
     * Deduplicates on record_key when present and stores cleaned JSONB payload.
     * Each entry in rows: { recordKey(String), payloadJson(String) }.
     */
    @Transactional
    public int loadGeneric(long jobId, String sourceType, List<String[]> rows) {
        String sql = "INSERT INTO ingested_record(job_id, source_type, record_key, payload) "
                   + "VALUES (?,?,?,?::jsonb) ON CONFLICT (record_key) WHERE record_key IS NOT NULL DO NOTHING";
        int inserted = 0;
        for (int from = 0; from < rows.size(); from += CHUNK) {
            List<String[]> chunk = rows.subList(from, Math.min(rows.size(), from + CHUNK));
            List<String> keys = chunk.stream().map(r -> r[0]).filter(k -> k != null && !k.isBlank()).toList();
            Set<String> existing = keys.isEmpty() ? Set.of() : new HashSet<>(named.queryForList(
                    "SELECT record_key FROM ingested_record WHERE record_key IN (:keys)",
                    new MapSqlParameterSource("keys", keys), String.class));
            List<String[]> fresh = chunk.stream().filter(r -> r[0] == null || !existing.contains(r[0])).toList();
            if (fresh.isEmpty()) continue;
            int[] res = jdbc.batchUpdate(sql, new BatchPreparedStatementSetter() {
                public void setValues(PreparedStatement ps, int i) throws SQLException {
                    String[] row = fresh.get(i);
                    ps.setLong(1, jobId);
                    ps.setString(2, sourceType);
                    if (row[0] == null) ps.setNull(3, Types.VARCHAR); else ps.setString(3, row[0]);
                    ps.setString(4, row[1]);
                }
                public int getBatchSize() { return fresh.size(); }
            });
            for (int r : res) if (r > 0 || r == Statement.SUCCESS_NO_INFO) inserted++;
        }
        return inserted;
    }
}
