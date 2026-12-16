package com.ingest.extract;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVParser;
import org.apache.commons.csv.CSVRecord;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Parsers for text based sources: CSV, TXT, PDF text, JSON, and database result sets. */
public final class TextParsers {
    public static final ObjectMapper MAPPER = new ObjectMapper();
    public static final int MAX_DB_ROWS = 200_000;

    private TextParsers() { }

    /** CSV / TXT (delimiter is auto-detected from the header line: , | tab ;). */
    public static List<Map<String, String>> delimited(byte[] data) throws IOException {
        return delimitedText(new String(data, StandardCharsets.UTF_8));
    }

    public static List<Map<String, String>> delimitedText(String text) throws IOException {
        if (text.startsWith("\uFEFF")) text = text.substring(1);
        List<Map<String, String>> rows = new ArrayList<>();
        if (text.isBlank()) return rows;
        char delim = detectDelimiter(text);
        if (delim == 0) {
            return extractLines(text);
        }
        try {
            CSVFormat fmt = CSVFormat.DEFAULT.builder()
                    .setDelimiter(delim)
                    .setHeader().setSkipHeaderRecord(true)
                    .setIgnoreEmptyLines(true)
                    .setIgnoreSurroundingSpaces(true)
                    .setAllowMissingColumnNames(true)
                    .build();
            try (CSVParser p = CSVParser.parse(text, fmt)) {
                List<String> headers = p.getHeaderNames();
                for (CSVRecord rec : p) {
                    Map<String, String> m = new LinkedHashMap<>();
                    for (int i = 0; i < headers.size(); i++) {
                        m.put(headers.get(i), i < rec.size() ? rec.get(i) : "");
                    }
                    rows.add(m);
                }
            }
        } catch (Exception notTabular) {
            rows.clear();
            return extractLines(text);
        }
        return rows.isEmpty() ? extractLines(text) : rows;
    }

    private static List<Map<String, String>> extractLines(String text) {
        List<Map<String, String>> rows = new ArrayList<>();
        int lineNo = 0;
        for (String line : text.split("\\r?\\n")) {
            if (line.isBlank()) continue;
            lineNo++;
            Map<String, String> m = new LinkedHashMap<>();
            m.put("line_no", String.valueOf(lineNo));
            m.put("content", line.trim());
            rows.add(m);
        }
        return rows;
    }

    static char detectDelimiter(String text) {
        String first = "";
        for (String line : text.split("\\r?\\n")) {
            if (!line.isBlank()) { first = line; break; }
        }
        char best = 0;
        int bestCount = 0;
        for (char c : new char[]{',', '|', '\t', ';'}) {
            int n = 0;
            for (char x : first.toCharArray()) if (x == c) n++;
            if (n > bestCount) { bestCount = n; best = c; }
        }
        return best;
    }

    /** JSON: an array of objects, or an object that contains an array of objects. */
    public static List<Map<String, String>> json(byte[] data) throws IOException {
        JsonNode root = MAPPER.readTree(data);
        JsonNode arr = root;
        if (root != null && root.isObject()) {
            arr = null;
            Iterator<Map.Entry<String, JsonNode>> it = root.fields();
            while (it.hasNext()) {
                Map.Entry<String, JsonNode> e = it.next();
                if (e.getValue().isArray()) { arr = e.getValue(); break; }
            }
            if (arr == null) arr = MAPPER.createArrayNode().add(root);   // a single object
        }
        if (arr == null || !arr.isArray()) throw new IOException("JSON must contain an array of objects");
        List<Map<String, String>> rows = new ArrayList<>();
        for (JsonNode n : arr) {
            Map<String, String> m = new LinkedHashMap<>();
            if (!n.isObject()) {
                m.put("value", n.isNull() ? "" : (n.isValueNode() ? n.asText() : n.toString()));
                rows.add(m);
                continue;
            }
            flattenJson("", n, m);
            rows.add(m);
        }
        return rows;
    }

    private static void flattenJson(String prefix, JsonNode node, Map<String, String> out) {
        Iterator<Map.Entry<String, JsonNode>> it = node.fields();
        while (it.hasNext()) {
            Map.Entry<String, JsonNode> e = it.next();
            String key = prefix.isEmpty() ? e.getKey() : prefix + "_" + e.getKey();
            JsonNode v = e.getValue();
            if (v != null && v.isObject() && v.size() > 0) {
                flattenJson(key, v, out);
            } else {
                out.put(key, (v == null || v.isNull()) ? "" : (v.isValueNode() ? v.asText() : v.toString()));
            }
        }
    }

    /** Read rows from another database with a read-only SELECT query. */
    public static List<Map<String, String>> database(String url, String user, String pass, String query) throws Exception {
        if (url == null || !url.startsWith("jdbc:postgresql:"))
            throw new IllegalArgumentException("Only PostgreSQL JDBC URLs are supported (jdbc:postgresql://host:port/db)");
        String q = query == null ? "" : query.trim();
        while (q.endsWith(";")) q = q.substring(0, q.length() - 1).trim();
        if (!q.toLowerCase(Locale.ROOT).startsWith("select") || q.contains(";"))
            throw new IllegalArgumentException("Only a single SELECT query is allowed");
        List<Map<String, String>> rows = new ArrayList<>();
        try (Connection c = DriverManager.getConnection(url, user, pass)) {
            c.setReadOnly(true);
            try (Statement st = c.createStatement()) {
                st.setMaxRows(MAX_DB_ROWS);
                st.setQueryTimeout(60);
                try (ResultSet rs = st.executeQuery(q)) {
                    ResultSetMetaData md = rs.getMetaData();
                    while (rs.next()) {
                        Map<String, String> m = new LinkedHashMap<>();
                        for (int i = 1; i <= md.getColumnCount(); i++) {
                            String v = rs.getString(i);
                            m.put(md.getColumnLabel(i), v == null ? "" : v);
                        }
                        rows.add(m);
                    }
                }
            }
        }
        return rows;
    }
}
