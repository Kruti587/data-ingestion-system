package com.ingest.repo;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Map;

/** Records user actions (login, upload, edit, delete, rollback, reset) in audit_log. */
@Repository
public class AuditRepository {
    private final JdbcTemplate jdbc;

    public AuditRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public void record(String username, String role, String action, String target, String details) {
        String u = username == null ? "system" : username;
        String r = role == null ? "SYSTEM" : role;
        jdbc.update("INSERT INTO audit_log(username, role, action, target, details) VALUES (?,?,?,?,?)",
                u, r, action, target, details);
    }

    public List<Map<String, Object>> recent(int limit) {
        int n = Math.max(1, Math.min(limit, 200));
        return jdbc.queryForList(
                "SELECT id, username, role, action, target, details, created_at FROM audit_log ORDER BY id DESC LIMIT ?",
                n);
    }
}
