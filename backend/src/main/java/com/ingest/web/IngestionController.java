package com.ingest.web;

import com.fasterxml.jackson.core.type.TypeReference;
import com.ingest.extract.FileExtractor;
import com.ingest.extract.TextParsers;
import com.ingest.repo.AuditRepository;
import com.ingest.repo.JobRepository;
import com.ingest.service.IngestionService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;

/** Data collection + upload + preview + retry: files, database and API sources. */
@RestController
@RequestMapping("/api")
public class IngestionController {
    public record DbRequest(String jdbcUrl, String username, String password, String query) { }
    public record ApiRequest(String url) { }
    public record RetryRequest(List<Map<String, Object>> rows) { }

    private final JobRepository repo;
    private final IngestionService service;
    private final AuditRepository audit;
    private final JdbcTemplate jdbc;

    public IngestionController(JobRepository repo, IngestionService service, AuditRepository audit, JdbcTemplate jdbc) {
        this.repo = repo;
        this.service = service;
        this.audit = audit;
        this.jdbc = jdbc;
    }

    @PostMapping("/preview")
    public Map<String, Object> preview(@RequestParam("file") MultipartFile file) throws Exception {
        if (file == null || file.isEmpty()) throw new IllegalArgumentException("File is empty");
        String name = file.getOriginalFilename() == null ? "unnamed" : file.getOriginalFilename();
        String type = FileExtractor.typeOf(name);
        if (type == null) throw new IllegalArgumentException("Unsupported file type: " + name);

        byte[] bytes = file.getBytes();
        String hash = sha256(bytes);
        List<Map<String, Object>> dups = repo.findDuplicateJobsByHash(hash);
        List<Map<String, String>> extracted = FileExtractor.extract(type, bytes);

        LinkedHashSet<String> headers = new LinkedHashSet<>();
        for (int i = 0; i < Math.min(extracted.size(), 10); i++) {
            headers.addAll(extracted.get(i).keySet());
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("fileName", name);
        out.put("type", type);
        out.put("totalRows", extracted.size());
        out.put("headers", new ArrayList<>(headers));
        out.put("rows", extracted.subList(0, Math.min(extracted.size(), 10)));
        out.put("fileHash", hash);
        out.put("duplicateOf", dups.isEmpty() ? null : dups.get(0));
        return out;
    }

    @PostMapping("/upload")
    public List<Map<String, Object>> upload(
            @RequestParam("files") MultipartFile[] files,
            @RequestParam(value = "mapping", required = false) String mappingJson,
            HttpServletRequest req) throws IOException {
        if (files == null || files.length == 0) throw new IllegalArgumentException("No file selected");
        for (MultipartFile f : files) {
            String n = f.getOriginalFilename() == null ? "unnamed" : f.getOriginalFilename();
            if (FileExtractor.typeOf(n) == null)
                throw new IllegalArgumentException("Unsupported file type: " + n + " (allowed: CSV, XLSX, XLS, JSON, TXT, PDF)");
            if (f.isEmpty()) throw new IllegalArgumentException("File is empty: " + n);
        }

        Map<String, String> mapping = (mappingJson == null || mappingJson.isBlank())
                ? Map.of()
                : TextParsers.MAPPER.readValue(mappingJson, new TypeReference<Map<String, String>>() {});

        String[] actor = actorOf(req);
        List<Map<String, Object>> out = new ArrayList<>();
        for (MultipartFile f : files) {
            final String name = f.getOriginalFilename() == null ? "unnamed" : f.getOriginalFilename();
            final String type = FileExtractor.typeOf(name);
            final byte[] bytes = f.getBytes();
            final String hash = sha256(bytes);
            List<Map<String, Object>> dups = repo.findDuplicateJobsByHash(hash);

            Map<String, Object> jobRes = start(type, name, hash, actor[0], actor[1], () -> {
                List<Map<String, String>> rows = FileExtractor.extract(type, bytes);
                return mapping.isEmpty() ? rows : applyMapping(rows, mapping);
            });
            if (!dups.isEmpty()) {
                jobRes.put("duplicateOf", dups.get(0));
                long jid = ((Number) jobRes.get("job_id")).longValue();
                repo.log(jid, "WARN", "EXTRACT", "Duplicate file detected: matches earlier Job #" + dups.get(0).get("id") + " (" + dups.get(0).get("source_name") + ")");
            }
            out.add(jobRes);
        }
        return out;
    }

    @PostMapping("/ingest/database")
    public Map<String, Object> database(@RequestBody DbRequest r, HttpServletRequest req) {
        if (r.jdbcUrl() == null || r.query() == null || r.query().isBlank())
            throw new IllegalArgumentException("JDBC URL and SELECT query are required");
        String q = r.query().trim();
        String label = "DB " + r.jdbcUrl() + " : " + (q.length() > 120 ? q.substring(0, 120) + "..." : q);
        String[] actor = actorOf(req);
        return start("DATABASE", label, null, actor[0], actor[1], () -> TextParsers.database(r.jdbcUrl(), r.username(), r.password(), r.query()));
    }

    @PostMapping("/ingest/api")
    public Map<String, Object> api(@RequestBody ApiRequest r, HttpServletRequest req) {
        if (r.url() == null || r.url().isBlank()) throw new IllegalArgumentException("API URL is required");
        String[] actor = actorOf(req);
        return start("API", r.url().trim(), null, actor[0], actor[1], () -> FileExtractor.api(r.url().trim()));
    }

    @PostMapping("/jobs/{id}/retry")
    public Map<String, Object> retry(@PathVariable long id, @RequestBody RetryRequest body, HttpServletRequest req) {
        if (body == null || body.rows() == null || body.rows().isEmpty()) {
            throw new IllegalArgumentException("No corrected rows provided");
        }
        Map<String, Object> job = jdbc.queryForMap("SELECT source_name, source_type FROM ingestion_job WHERE id=?", id);
        String sourceType = String.valueOf(job.get("source_type"));
        Map<String, Object> res = service.retryFailedRows(id, sourceType, body.rows());
        Integer rem = jdbc.queryForObject("SELECT COUNT(*) FROM failed_record WHERE job_id=?", Integer.class, id);
        int remaining = rem == null ? 0 : rem;
        repo.updateJobAfterRetry(id, (Integer) res.get("loaded"), (Integer) res.get("duplicates"), remaining);

        String[] actor = actorOf(req);
        audit.record(actor[0], actor[1], "RETRY_FAILED", "job#" + id,
                "Retried " + body.rows().size() + " rows; loaded=" + res.get("loaded") + ", remainingFailed=" + remaining);
        return Map.of("loaded", res.get("loaded"), "duplicates", res.get("duplicates"),
                "remainingFailed", remaining, "stillFailed", res.get("stillFailed"));
    }

    private Map<String, Object> start(String type, String name, String hash, String user, String role, IngestionService.Extract extract) {
        long id = repo.createJob(name, type, hash, user);
        audit.record(user, role, "UPLOAD", "job#" + id, type + ": " + name);
        try {
            service.run(id, type, name, extract);
        } catch (TaskRejectedException e) {
            repo.log(id, "ERROR", "EXTRACT", "System busy - job queue is full, please retry");
            repo.finishJob(id, "FAILED", 0, 0, 0, 0, 0, "System busy - job queue is full");
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("job_id", id);
        m.put("source", name);
        m.put("type", type);
        m.put("status", "RECEIVED");
        return m;
    }

    private static List<Map<String, String>> applyMapping(List<Map<String, String>> rows, Map<String, String> mapping) {
        List<Map<String, String>> out = new ArrayList<>(rows.size());
        for (Map<String, String> r : rows) {
            Map<String, String> mapped = new LinkedHashMap<>();
            for (Map.Entry<String, String> e : r.entrySet()) {
                String target = mapping.getOrDefault(e.getKey(), e.getKey());
                if (target == null || target.isBlank() || "__skip__".equals(target)) continue;
                mapped.put(target.trim(), e.getValue());
            }
            out.add(mapped);
        }
        return out;
    }

    private static String sha256(byte[] data) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(data);
            return HexFormat.of().formatHex(d);
        } catch (Exception e) {
            return null;
        }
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
