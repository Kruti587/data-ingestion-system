package com.ingest.web;

import com.ingest.extract.FileExtractor;
import com.ingest.extract.TextParsers;
import com.ingest.repo.JobRepository;
import com.ingest.service.IngestionService;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Data collection + upload: files, database and API sources. Every call creates one background job. */
@RestController
@RequestMapping("/api")
public class IngestionController {
    public record DbRequest(String jdbcUrl, String username, String password, String query) { }
    public record ApiRequest(String url) { }

    private final JobRepository repo;
    private final IngestionService service;

    public IngestionController(JobRepository repo, IngestionService service) {
        this.repo = repo;
        this.service = service;
    }

    @PostMapping("/upload")
    public List<Map<String, Object>> upload(@RequestParam("files") MultipartFile[] files) throws IOException {
        if (files == null || files.length == 0) throw new IllegalArgumentException("No file selected");
        for (MultipartFile f : files) {                      // validate everything first
            String n = f.getOriginalFilename() == null ? "unnamed" : f.getOriginalFilename();
            if (FileExtractor.typeOf(n) == null)
                throw new IllegalArgumentException("Unsupported file type: " + n + " (allowed: CSV, XLSX, XLS, JSON, TXT, PDF)");
            if (f.isEmpty()) throw new IllegalArgumentException("File is empty: " + n);
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (MultipartFile f : files) {
            final String name = f.getOriginalFilename() == null ? "unnamed" : f.getOriginalFilename();
            final String type = FileExtractor.typeOf(name);
            final byte[] bytes = f.getBytes();
            out.add(start(type, name, () -> FileExtractor.extract(type, bytes)));
        }
        return out;
    }

    @PostMapping("/ingest/database")
    public Map<String, Object> database(@RequestBody DbRequest r) {
        if (r.jdbcUrl() == null || r.query() == null || r.query().isBlank())
            throw new IllegalArgumentException("JDBC URL and SELECT query are required");
        String q = r.query().trim();
        String label = "DB " + r.jdbcUrl() + " : " + (q.length() > 120 ? q.substring(0, 120) + "..." : q);
        return start("DATABASE", label, () -> TextParsers.database(r.jdbcUrl(), r.username(), r.password(), r.query()));
    }

    @PostMapping("/ingest/api")
    public Map<String, Object> api(@RequestBody ApiRequest r) {
        if (r.url() == null || r.url().isBlank()) throw new IllegalArgumentException("API URL is required");
        return start("API", r.url().trim(), () -> FileExtractor.api(r.url().trim()));
    }

    private Map<String, Object> start(String type, String name, IngestionService.Extract extract) {
        long id = repo.createJob(name, type);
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
}
