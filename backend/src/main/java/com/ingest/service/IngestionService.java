package com.ingest.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.ingest.core.RecordProcessor;
import com.ingest.core.RecordProcessor.Customer;
import com.ingest.extract.TextParsers;
import com.ingest.repo.JobRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The ingestion pipeline: EXTRACT -> VALIDATE -> CLEAN -> TRANSFORM -> LOAD,
 * with logging and error recording at every stage. Runs asynchronously (one job = one source).
 */
@Service
public class IngestionService {
    private static final Logger log = LoggerFactory.getLogger(IngestionService.class);

    /** Function that reads the source (file / database / API). */
    @FunctionalInterface
    public interface Extract { List<Map<String, String>> get() throws Exception; }

    private final JobRepository repo;

    public IngestionService(JobRepository repo) { this.repo = repo; }

    @Async("ingestExecutor")
    public void run(long jobId, String sourceType, String sourceName, Extract extract) {
        int total = 0, failed = 0, duplicates = 0, missing = 0, loaded = 0;
        try {
            repo.setStatus(jobId, "PROCESSING", null);

            // 1) EXTRACT
            note(jobId, "INFO", "EXTRACT", "Reading " + sourceType + " source: " + sourceName);
            List<Map<String, String>> raw = extract.get();
            total = raw.size();
            note(jobId, "INFO", "EXTRACT", "Extracted " + total + " data rows");
            if (total == 0) {
                note(jobId, "ERROR", "EXTRACT", "No data rows found in the source");
                repo.finishJob(jobId, "FAILED", 0, 0, 0, 0, 0, "No data rows found");
                return;
            }

            // 2-4) Generic schema-agnostic VALIDATE + CLEAN + TRANSFORM + LOAD
            runGeneric(jobId, sourceType, raw);
        } catch (Exception e) {
            log.error("Job {} failed", jobId, e);
            String msg = e.getClass().getSimpleName() + ": " + e.getMessage();
            try {
                note(jobId, "ERROR", "LOAD", "Job failed - " + msg);
                repo.finishJob(jobId, "FAILED", total, 0, failed, duplicates, missing, msg);
            } catch (Exception inner) {
                log.error("Could not record failure of job {}", jobId, inner);
            }
        }
    }

    private void runGeneric(long jobId, String sourceType, List<Map<String, String>> raw) {
        int total = raw.size();
        List<String[]> unique = new ArrayList<>();
        List<Object[]> failedRows = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        int dupInFile = 0, missing = 0, rowNo = 0;

        for (Map<String, String> r : raw) {
            rowNo++;
            Map<String, String> cleaned = new java.util.LinkedHashMap<>();
            boolean hasAnyValue = false;
            for (Map.Entry<String, String> e : r.entrySet()) {
                String k = cleanKey(e.getKey());
                if (k.isEmpty()) continue;
                String v = e.getValue() == null ? "" : e.getValue().trim();
                if (v.isEmpty()) {
                    v = "UNKNOWN";
                    missing++;
                } else {
                    hasAnyValue = true;
                }
                cleaned.put(k, v);
            }
            if (!hasAnyValue || cleaned.isEmpty()) {
                failedRows.add(new Object[]{rowNo, toJson(r), "Row contains no non-empty values"});
                continue;
            }
            String key = extractGenericKey(cleaned);
            if (key != null && !seen.add(key)) {
                dupInFile++;
                continue;
            }
            unique.add(new String[]{key, toJson(cleaned)});
        }

        int failed = failedRows.size();
        repo.saveFailed(jobId, failedRows);
        note(jobId, failed > 0 ? "WARN" : "INFO", "VALIDATE", "Validation finished: "
                + (total - failed) + " valid, " + failed + " empty/rejected");
        note(jobId, "INFO", "CLEAN", "Removed " + dupInFile + " duplicate row(s); filled " + missing
                + " missing value(s) -> UNKNOWN");
        note(jobId, "INFO", "TRANSFORM", "Normalized keys and serialized " + unique.size() + " dynamic record(s)");

        int loaded = repo.loadGeneric(jobId, sourceType, unique);
        int dupInDb = unique.size() - loaded;
        int duplicates = dupInFile + dupInDb;
        note(jobId, "INFO", "LOAD", "Loaded " + loaded + " record(s) into ingested_record; "
                + dupInDb + " duplicate(s) skipped");

        String status = failed > 0 ? "COMPLETED_WITH_ERRORS" : "COMPLETED";
        repo.finishJob(jobId, status, total, loaded, failed, duplicates, missing,
                "total=" + total + ", loaded=" + loaded + ", failed=" + failed + ", duplicates=" + duplicates);
        note(jobId, "INFO", "LOAD", "Job finished with status " + status);
    }

    private static String cleanKey(String h) {
        if (h == null) return "";
        return h.replace("\uFEFF", "").trim().toLowerCase(java.util.Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "_").replaceAll("^_+|_+$", "");
    }

    private static String extractGenericKey(Map<String, String> row) {
        for (String candidate : new String[]{"id", "session_id", "uuid", "record_id", "employee_id", "emp_id", "order_id", "code", "key"}) {
            String v = row.get(candidate);
            if (v != null && !v.isBlank() && !"UNKNOWN".equals(v)) {
                return v.length() > 255 ? v.substring(0, 255) : v;
            }
        }
        return null;
    }

    private void note(long jobId, String level, String stage, String msg) {
        log.info("[job {}] {} {}", jobId, stage, msg);
        repo.log(jobId, level, stage, msg);
    }

    private static String toJson(Map<String, String> row) {
        try { return TextParsers.MAPPER.writeValueAsString(row); }
        catch (JsonProcessingException e) { return String.valueOf(row); }
    }
}
