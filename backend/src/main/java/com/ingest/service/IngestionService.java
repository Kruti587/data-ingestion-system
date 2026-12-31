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

    private static final Set<String> EMAIL_KEYS = Set.of("email", "email_address", "e_mail", "mail", "email_id");
    private static final Set<String> PHONE_KEYS = Set.of("phone", "phone_number", "mobile", "contact", "contact_no", "mobile_no");
    private static final Set<String> AMOUNT_KEYS = Set.of("amount", "total", "order_amount", "price", "salary");
    private static final Set<String> DATE_KEYS = Set.of("order_date", "date", "orderdate", "joining_date", "joiningdate");
    private static final Set<String> NAME_KEYS = Set.of("full_name", "name", "customer_name", "fullname");
    private static final Set<String> ID_KEYS = Set.of("customer_id", "cust_id", "customerid", "customer_no", "customer_number", "id", "session_id", "uuid", "record_id", "employee_id", "emp_id", "order_id");

    private void runGeneric(long jobId, String sourceType, List<Map<String, String>> raw) {
        int total = raw.size();
        List<String[]> unique = new ArrayList<>();
        List<Object[]> failedRows = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        int dupInFile = 0, missing = 0, rowNo = 0;

        for (Map<String, String> r : raw) {
            rowNo++;
            Map<String, String> cleaned = new java.util.LinkedHashMap<>();
            List<String> errors = new ArrayList<>();
            boolean hasAnyValue = false;

            for (Map.Entry<String, String> e : r.entrySet()) {
                String origKey = e.getKey() == null ? "" : e.getKey().replace("\uFEFF", "").trim();
                String k = cleanKey(origKey);
                if (origKey.isEmpty() || k.isEmpty()) continue;
                String v = e.getValue() == null ? "" : e.getValue().trim();

                if (v.isEmpty()) {
                    if (AMOUNT_KEYS.contains(k)) {
                        v = "0.00";
                        missing++;
                    } else if (PHONE_KEYS.contains(k) || DATE_KEYS.contains(k)) {
                        v = "";
                    } else {
                        v = "UNKNOWN";
                        missing++;
                    }
                    cleaned.put(origKey, v);
                    continue;
                }

                hasAnyValue = true;
                if (EMAIL_KEYS.contains(k)) {
                    if (!RecordProcessor.EMAIL.matcher(v).matches()) {
                        errors.add("invalid email format: " + v);
                    } else {
                        v = v.toLowerCase(java.util.Locale.ROOT);
                    }
                } else if (PHONE_KEYS.contains(k)) {
                    String digits = v.replaceAll("\\D", "");
                    if (digits.length() < 10 || digits.length() > 13) {
                        errors.add("invalid phone number: " + v);
                    } else {
                        v = digits;
                    }
                } else if (AMOUNT_KEYS.contains(k)) {
                    String num = v.replaceAll("[,\\s\\u20B9$]", "");
                    try {
                        java.math.BigDecimal a = new java.math.BigDecimal(num);
                        if (a.signum() < 0) errors.add(k + " cannot be negative: " + v);
                        else v = a.setScale(2, java.math.RoundingMode.HALF_UP).toPlainString();
                    } catch (NumberFormatException ex) {
                        errors.add("invalid " + origKey + ": " + v);
                    }
                } else if (DATE_KEYS.contains(k)) {
                    java.time.LocalDate d = RecordProcessor.parseDate(v);
                    if (d == null) errors.add("invalid date format: " + v);
                    else v = d.toString();
                } else if (NAME_KEYS.contains(k) || "city".equals(k)) {
                    v = RecordProcessor.titleCase(v);
                }

                cleaned.put(origKey, v);
            }

            if (!hasAnyValue || cleaned.isEmpty()) {
                if (errors.isEmpty()) errors.add("Row contains no non-empty values");
            }
            if (!errors.isEmpty()) {
                failedRows.add(new Object[]{rowNo, toJson(r), String.join("; ", errors)});
                continue;
            }

            String key = extractGenericKey(cleaned);
            if (key != null && !seen.add(key)) {
                dupInFile++;
                note(jobId, "WARN", "CLEAN", "Row " + rowNo + ": duplicate key '" + key + "' inside the source - skipped");
                continue;
            }
            unique.add(new String[]{key, toJson(cleaned)});
        }

        int failed = failedRows.size();
        repo.saveFailed(jobId, failedRows);
        note(jobId, failed > 0 ? "WARN" : "INFO", "VALIDATE", "Validation finished: "
                + (total - failed) + " valid, " + failed + " rejected (see failed records)");
        note(jobId, "INFO", "CLEAN", "Removed " + dupInFile + " duplicate row(s); filled " + missing
                + " missing optional value(s) (amount -> 0.00, other -> UNKNOWN)");
        note(jobId, "INFO", "TRANSFORM", "Standardized keys, emails, phones, amounts, dates and casing for "
                + unique.size() + " record(s)");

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

    /** Re-validates, cleans, and loads user-corrected rejected rows for an existing job. */
    public Map<String, Object> retryFailedRows(long jobId, String sourceType, List<Map<String, Object>> corrections) {
        List<String[]> toLoad = new ArrayList<>();
        List<Integer> fixedRowNos = new ArrayList<>();
        List<Map<String, Object>> stillFailed = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        int dupInBatch = 0;

        for (Map<String, Object> entry : corrections) {
            int rowNo = ((Number) entry.get("rowNo")).intValue();
            @SuppressWarnings("unchecked")
            Map<String, String> raw = (Map<String, String>) entry.get("data");
            Map<String, String> cleaned = new java.util.LinkedHashMap<>();
            List<String> errors = new ArrayList<>();
            boolean hasAnyValue = false;

            for (Map.Entry<String, String> e : raw.entrySet()) {
                String k = cleanKey(e.getKey());
                if (k.isEmpty()) continue;
                String v = e.getValue() == null ? "" : e.getValue().trim();
                if (v.isEmpty()) {
                    if (ID_KEYS.contains(k) || NAME_KEYS.contains(k) || EMAIL_KEYS.contains(k)) {
                        errors.add(k + " is missing");
                        continue;
                    }
                    v = AMOUNT_KEYS.contains(k) ? "0.00" : (PHONE_KEYS.contains(k) || DATE_KEYS.contains(k) ? "" : "UNKNOWN");
                    cleaned.put(k, v);
                    continue;
                }
                hasAnyValue = true;
                if (EMAIL_KEYS.contains(k)) {
                    if (!RecordProcessor.EMAIL.matcher(v).matches()) errors.add("invalid email format: " + v);
                    else v = v.toLowerCase(java.util.Locale.ROOT);
                } else if (PHONE_KEYS.contains(k)) {
                    String digits = v.replaceAll("\\D", "");
                    if (digits.length() < 10 || digits.length() > 13) errors.add("invalid phone number: " + v);
                    else v = digits;
                } else if (AMOUNT_KEYS.contains(k)) {
                    String num = v.replaceAll("[,\\s\\u20B9$]", "");
                    try {
                        java.math.BigDecimal a = new java.math.BigDecimal(num);
                        if (a.signum() < 0) errors.add(k + " cannot be negative: " + v);
                        else v = a.setScale(2, java.math.RoundingMode.HALF_UP).toPlainString();
                    } catch (NumberFormatException ex) {
                        errors.add("invalid " + k + ": " + v);
                    }
                } else if (DATE_KEYS.contains(k)) {
                    java.time.LocalDate d = RecordProcessor.parseDate(v);
                    if (d == null) errors.add("invalid date format: " + v);
                    else v = d.toString();
                } else if (NAME_KEYS.contains(k) || "city".equals(k)) {
                    v = RecordProcessor.titleCase(v);
                }
                cleaned.put(k, v);
            }

            if (!hasAnyValue || cleaned.isEmpty()) {
                if (errors.isEmpty()) errors.add("Row contains no non-empty values");
            }
            if (!errors.isEmpty()) {
                stillFailed.add(Map.of("rowNo", rowNo, "reason", String.join("; ", errors)));
                continue;
            }
            fixedRowNos.add(rowNo);
            String key = extractGenericKey(cleaned);
            if (key != null && !seen.add(key)) {
                dupInBatch++;
                continue;
            }
            toLoad.add(new String[]{key, toJson(cleaned)});
        }

        int loaded = toLoad.isEmpty() ? 0 : repo.loadGeneric(jobId, sourceType, toLoad);
        int dups = dupInBatch + (toLoad.size() - loaded);
        for (int rn : fixedRowNos) repo.deleteFailedRow(jobId, rn);

        note(jobId, "INFO", "LOAD", "Retried " + corrections.size() + " rejected row(s): "
                + loaded + " loaded, " + dups + " duplicate(s), " + stillFailed.size() + " still invalid");
        return Map.of("loaded", loaded, "duplicates", dups, "fixedCount", fixedRowNos.size(), "stillFailed", stillFailed);
    }

    private static String cleanKey(String h) {
        if (h == null) return "";
        return h.replace("\uFEFF", "").trim().toLowerCase(java.util.Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "_").replaceAll("^_+|_+$", "");
    }

    private static String extractGenericKey(Map<String, String> row) {
        for (Map.Entry<String, String> e : row.entrySet()) {
            String k = cleanKey(e.getKey());
            if (ID_KEYS.contains(k) || "code".equals(k) || "key".equals(k)) {
                String v = e.getValue();
                if (v != null && !v.isBlank() && !"UNKNOWN".equals(v)) {
                    return v.length() > 255 ? v.substring(0, 255) : v;
                }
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
