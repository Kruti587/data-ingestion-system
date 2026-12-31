package com.ingest.web;

import com.ingest.extract.TextParsers;
import com.ingest.repo.AuditRepository;
import com.ingest.repo.JobRepository;
import com.ingest.service.ReportService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Monitoring, logs, failed records, loaded data and report export. */
@RestController
@RequestMapping("/api")
public class MonitorController {
    private static final MediaType XLSX =
            MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    private final JdbcTemplate jdbc;
    private final ReportService reports;
    private final JobRepository repo;
    private final AuditRepository audit;

    public MonitorController(JdbcTemplate jdbc, ReportService reports, JobRepository repo, AuditRepository audit) {
        this.jdbc = jdbc;
        this.reports = reports;
        this.repo = repo;
        this.audit = audit;
    }

    @GetMapping("/health")
    public Map<String, Object> health() {
        Integer one = jdbc.queryForObject("SELECT 1", Integer.class);
        return Map.of("status", "UP", "database", one != null && one == 1 ? "UP" : "DOWN");
    }

    /** DATA MONITORING: live status counters for the dashboard. */
    @GetMapping("/monitor/summary")
    public Map<String, Object> summary() {
        Map<String, Object> m = new LinkedHashMap<>(jdbc.queryForMap(
                "SELECT COUNT(*) AS total_jobs, "
              + "COUNT(*) FILTER (WHERE status IN ('RECEIVED','PROCESSING')) AS running, "
              + "COUNT(*) FILTER (WHERE status='COMPLETED') AS completed, "
              + "COUNT(*) FILTER (WHERE status='COMPLETED_WITH_ERRORS') AS completed_with_errors, "
              + "COUNT(*) FILTER (WHERE status='FAILED') AS failed, "
              + "COALESCE(SUM(total_records),0) AS total_records, COALESCE(SUM(loaded_records),0) AS loaded_records, "
              + "COALESCE(SUM(failed_records),0) AS failed_records, COALESCE(SUM(duplicate_records),0) AS duplicate_records "
              + "FROM ingestion_job"));
        Long gRows = jdbc.queryForObject("SELECT COUNT(*) FROM ingested_record", Long.class);
        m.put("customer_rows", gRows == null ? 0 : gRows);
        return m;
    }

    @GetMapping("/jobs")
    public List<Map<String, Object>> jobs() {
        return jdbc.queryForList("SELECT * FROM ingestion_job ORDER BY id DESC LIMIT 100");
    }

    @GetMapping("/jobs/{id}")
    public Map<String, Object> job(@PathVariable long id) {
        return jdbc.queryForMap("SELECT * FROM ingestion_job WHERE id=?", id);
    }

    @GetMapping("/jobs/{id}/logs")
    public List<Map<String, Object>> logs(@PathVariable long id) {
        return jdbc.queryForList("SELECT logged_at, level, stage, message FROM ingestion_log WHERE job_id=? ORDER BY id", id);
    }

    @GetMapping("/jobs/{id}/failed")
    public List<Map<String, Object>> failed(@PathVariable long id) {
        return jdbc.queryForList("SELECT row_no, error_reason, raw_data FROM failed_record WHERE job_id=? ORDER BY row_no LIMIT 1000", id);
    }

    /** Loaded (target) data with paging, search, and per-job dynamic schema support. */
    @GetMapping("/data")
    public Map<String, Object> data(@RequestParam(defaultValue = "0") int page,
                                    @RequestParam(defaultValue = "20") int size,
                                    @RequestParam(defaultValue = "") String q,
                                    @RequestParam(required = false) Long jobId) throws Exception {
        int s = Math.max(1, Math.min(size, 200));
        int p = Math.max(0, page);
        String like = "%" + q.trim() + "%";

        List<Map<String, Object>> jobList = jdbc.queryForList(
                "SELECT id, source_name, source_type, loaded_records FROM ingestion_job "
              + "WHERE loaded_records > 0 ORDER BY id DESC LIMIT 50");

        Long activeJobId = jobId;
        if (activeJobId == null && !jobList.isEmpty()) {
            activeJobId = ((Number) jobList.get(0).get("id")).longValue();
        }

        boolean filterJob = activeJobId != null && activeJobId > 0;
        String where = filterJob
                ? "WHERE job_id = ? AND (payload::text ILIKE ? OR COALESCE(record_key,'') ILIKE ?)"
                : "WHERE (payload::text ILIKE ? OR COALESCE(record_key,'') ILIKE ?)";

        Long total = filterJob
                ? jdbc.queryForObject("SELECT COUNT(*) FROM ingested_record " + where, Long.class, activeJobId, like, like)
                : jdbc.queryForObject("SELECT COUNT(*) FROM ingested_record " + where, Long.class, like, like);

        List<Map<String, Object>> raw = filterJob
                ? jdbc.queryForList("SELECT id, source_type, job_id, payload::text AS payload FROM ingested_record "
                        + where + " ORDER BY id DESC LIMIT ? OFFSET ?", activeJobId, like, like, s, p * s)
                : jdbc.queryForList("SELECT id, source_type, job_id, payload::text AS payload FROM ingested_record "
                        + where + " ORDER BY id DESC LIMIT ? OFFSET ?", like, like, s, p * s);

        List<Map<String, Object>> rows = new java.util.ArrayList<>();
        java.util.LinkedHashSet<String> cols = new java.util.LinkedHashSet<>();
        for (Map<String, Object> r : raw) {
            Map<String, Object> parsed = TextParsers.MAPPER.readValue(
                    String.valueOf(r.get("payload")),
                    new com.fasterxml.jackson.core.type.TypeReference<LinkedHashMap<String, Object>>() {});
            cols.addAll(parsed.keySet());
            parsed.put("_id", r.get("id"));
            parsed.put("_source_type", r.get("source_type"));
            parsed.put("_job_id", r.get("job_id"));
            rows.add(parsed);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("page", p);
        out.put("size", s);
        out.put("total", total == null ? 0L : total);
        out.put("activeJobId", activeJobId == null ? 0L : activeJobId);
        out.put("jobs", jobList);
        out.put("columns", new java.util.ArrayList<>(cols));
        out.put("rows", rows);
        return out;
    }

    @PutMapping("/data/records/{id}")
    public Map<String, Object> updateRecord(@PathVariable long id, @RequestBody Map<String, Object> payload, HttpServletRequest req) throws Exception {
        Map<String, Object> clean = new LinkedHashMap<>(payload);
        clean.remove("_id");
        clean.remove("_source_type");
        clean.remove("_job_id");
        String json = TextParsers.MAPPER.writeValueAsString(clean);
        int updated = repo.updateGenericRecord(id, json);
        String[] actor = actorOf(req);
        audit.record(actor[0], actor[1], "EDIT_RECORD", "record#" + id, "Updated fields in ingested_record");
        return Map.of("updated", updated);
    }

    @DeleteMapping("/data/records/{id}")
    public Map<String, Object> deleteRecord(@PathVariable long id, HttpServletRequest req) {
        int deleted = repo.deleteGenericRecord(id);
        String[] actor = actorOf(req);
        audit.record(actor[0], actor[1], "DELETE_RECORD", "record#" + id, "Deleted row from ingested_record");
        return Map.of("deleted", deleted);
    }

    @DeleteMapping("/data/columns")
    public Map<String, Object> deleteColumn(@RequestParam(defaultValue = "0") long jobId,
                                            @RequestParam String name,
                                            HttpServletRequest req) {
        if (name == null || name.isBlank()) throw new IllegalArgumentException("Column name is required");
        int updated = repo.deleteColumn(jobId, name);
        String[] actor = actorOf(req);
        audit.record(actor[0], actor[1], "DELETE_COLUMN", (jobId > 0 ? "job#" + jobId : "all") + ":" + name,
                "Removed column '" + name + "' from " + updated + " record(s)");
        return Map.of("updated", updated, "column", name);
    }

    @DeleteMapping("/jobs/{id}")
    public Map<String, Object> rollbackJob(@PathVariable long id, HttpServletRequest req) {
        int removed = repo.rollbackJob(id);
        String[] actor = actorOf(req);
        audit.record(actor[0], actor[1], "ROLLBACK_JOB", "job#" + id, "Removed " + removed + " loaded record(s)");
        return Map.of("status", "ROLLED_BACK", "removed", removed);
    }

    @GetMapping("/jobs/{id}/failed/csv")
    public ResponseEntity<byte[]> failedCsv(@PathVariable long id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT row_no, error_reason, raw_data FROM failed_record WHERE job_id=? ORDER BY row_no", id);
        StringBuilder sb = new StringBuilder("row_no,error_reason,raw_data\n");
        for (Map<String, Object> r : rows) {
            sb.append(r.get("row_no")).append(',')
              .append(csvEscape(String.valueOf(r.get("error_reason")))).append(',')
              .append(csvEscape(String.valueOf(r.get("raw_data")))).append('\n');
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"failed-records-job-" + id + ".csv\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=UTF-8"))
                .body(sb.toString().getBytes(StandardCharsets.UTF_8));
    }

    @GetMapping("/audit")
    public List<Map<String, Object>> auditLog(@RequestParam(defaultValue = "100") int limit) {
        return audit.recent(limit);
    }

    /** REPORT GENERATION: format = xlsx | pdf */
    @GetMapping("/jobs/{id}/report")
    public ResponseEntity<byte[]> jobReport(@PathVariable long id, @RequestParam(defaultValue = "xlsx") String format) throws Exception {
        var sections = reports.jobSections(id);
        return file("ingestion-report-job-" + id, format, "Data Ingestion Report - Job " + id, sections);
    }

    @GetMapping("/reports/summary")
    public ResponseEntity<byte[]> summaryReport(@RequestParam(defaultValue = "xlsx") String format) throws Exception {
        return file("ingestion-summary-report", format, "Data Ingestion - Summary Report", reports.summarySections());
    }

    private ResponseEntity<byte[]> file(String base, String format, String title, List<ReportService.Section> sections) throws Exception {
        boolean pdf = "pdf".equalsIgnoreCase(format);
        byte[] body = pdf ? reports.toPdf(title, sections) : reports.toXlsx(sections);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + base + (pdf ? ".pdf" : ".xlsx") + "\"")
                .contentType(pdf ? MediaType.APPLICATION_PDF : XLSX)
                .body(body);
    }

    /** Demo helper: wipe all ingested data so a demo can be repeated from a clean state. */
    @DeleteMapping("/data")
    public Map<String, String> reset(HttpServletRequest req) {
        jdbc.execute("TRUNCATE TABLE ingested_record, customer_data, failed_record, ingestion_log, ingestion_job RESTART IDENTITY CASCADE");
        String[] actor = actorOf(req);
        audit.record(actor[0], actor[1], "RESET_ALL", "database", "Cleared all ingested data and job history");
        return Map.of("status", "All ingested data cleared");
    }

    private static String csvEscape(String s) {
        return "\"" + (s == null ? "" : s.replace("\"", "\"\"")) + "\"";
    }

    private static String[] actorOf(HttpServletRequest req) {
        HttpSession s = req.getSession(false);
        if (s == null) return new String[]{"system", "SYSTEM"};
        return new String[]{
                String.valueOf(s.getAttribute(AuthController.SESSION_USER)),
                String.valueOf(s.getAttribute(AuthController.SESSION_ROLE))
        };
    }
}
