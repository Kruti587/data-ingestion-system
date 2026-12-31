package com.ingest.web;

import com.ingest.repo.AuditRepository;
import jakarta.annotation.PostConstruct;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.List;
import java.util.Map;

/** Session-based authentication backed by PostgreSQL app_user table. */
@RestController
@RequestMapping("/api/auth")
public class AuthController {
    public static final String SESSION_USER = "AUTH_USER";
    public static final String SESSION_ROLE = "AUTH_ROLE";

    public record LoginRequest(String username, String password) { }

    private final JdbcTemplate jdbc;
    private final AuditRepository audit;

    public AuthController(JdbcTemplate jdbc, AuditRepository audit) {
        this.jdbc = jdbc;
        this.audit = audit;
    }

    @PostConstruct
    public void seedDefaultUsers() {
        Integer adminCount = jdbc.queryForObject("SELECT COUNT(*) FROM app_user WHERE username = ?", Integer.class,
                System.getenv().getOrDefault("APP_AUTH_USER", "admin"));
        if (adminCount != null && adminCount == 0) {
            String user = System.getenv().getOrDefault("APP_AUTH_USER", "admin");
            String pass = System.getenv().getOrDefault("APP_AUTH_PASS", "admin123");
            jdbc.update("INSERT INTO app_user(username, password_hash, role) VALUES (?,?,?)",
                    user, hashPassword(pass), "ADMIN");
        }
        Integer studentCount = jdbc.queryForObject("SELECT COUNT(*) FROM app_user WHERE username = 'student'", Integer.class);
        if (studentCount != null && studentCount == 0) {
            jdbc.update("INSERT INTO app_user(username, password_hash, role) VALUES (?,?,?)",
                    "student", hashPassword("student123"), "STUDENT");
        }
    }

    @PostMapping("/login")
    public ResponseEntity<Map<String, Object>> login(@RequestBody LoginRequest req, HttpServletRequest httpReq) {
        if (req.username() == null || req.password() == null || req.username().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Username and password are required"));
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT username, password_hash, role FROM app_user WHERE username = ?",
                req.username().trim());
        if (rows.isEmpty() || !verifyPassword(req.password(), String.valueOf(rows.get(0).get("password_hash")))) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Invalid username or password"));
        }
        String username = String.valueOf(rows.get(0).get("username"));
        String role = String.valueOf(rows.get(0).get("role"));
        HttpSession session = httpReq.getSession(true);
        session.setAttribute(SESSION_USER, username);
        session.setAttribute(SESSION_ROLE, role);
        audit.record(username, role, "LOGIN", "session", "User signed in");
        return ResponseEntity.ok(Map.of("authenticated", true, "username", username, "role", role));
    }

    @PostMapping("/logout")
    public Map<String, Object> logout(HttpServletRequest httpReq) {
        HttpSession session = httpReq.getSession(false);
        if (session != null) {
            Object u = session.getAttribute(SESSION_USER);
            Object r = session.getAttribute(SESSION_ROLE);
            if (u != null) audit.record(String.valueOf(u), String.valueOf(r), "LOGOUT", "session", "User signed out");
            session.invalidate();
        }
        return Map.of("authenticated", false);
    }

    @GetMapping("/me")
    public ResponseEntity<Map<String, Object>> me(HttpServletRequest httpReq) {
        HttpSession session = httpReq.getSession(false);
        if (session == null || session.getAttribute(SESSION_USER) == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("authenticated", false));
        }
        return ResponseEntity.ok(Map.of(
                "authenticated", true,
                "username", session.getAttribute(SESSION_USER),
                "role", session.getAttribute(SESSION_ROLE)));
    }

    private static String hashPassword(String password) {
        byte[] salt = new byte[16];
        new SecureRandom().nextBytes(salt);
        byte[] dk = pbkdf2(password.toCharArray(), salt);
        return Base64.getEncoder().encodeToString(salt) + ":" + Base64.getEncoder().encodeToString(dk);
    }

    private static boolean verifyPassword(String password, String stored) {
        String[] parts = stored.split(":");
        if (parts.length != 2) return false;
        byte[] salt = Base64.getDecoder().decode(parts[0]);
        byte[] expected = Base64.getDecoder().decode(parts[1]);
        byte[] actual = pbkdf2(password.toCharArray(), salt);
        return MessageDigest.isEqual(expected, actual);
    }

    private static byte[] pbkdf2(char[] password, byte[] salt) {
        try {
            PBEKeySpec spec = new PBEKeySpec(password, salt, 65536, 256);
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } catch (Exception e) {
            throw new IllegalStateException("Password hashing failed", e);
        }
    }
}
