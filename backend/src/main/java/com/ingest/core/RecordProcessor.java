package com.ingest.core;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Core data-quality logic (no framework dependencies, so it is easy to unit test).
 * Steps: normalise headers -> validate -> clean (missing values) -> transform.
 */
public final class RecordProcessor {

    /** Target (centralised) record format. */
    public record Customer(String customerId, String fullName, String email, String phone,
                           String city, BigDecimal amount, LocalDate orderDate) { }

    /** Outcome of processing one source row. */
    public static final class Result {
        public final List<String> errors = new ArrayList<>();
        public Customer record;
        public int missingFilled;
        public boolean ok() { return errors.isEmpty(); }
    }

    public static final Pattern EMAIL =
            Pattern.compile("^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,}$");

    private static final DateTimeFormatter[] DATE_FORMATS = {
            fmt("uuuu-MM-dd"), fmt("dd-MM-uuuu"), fmt("dd/MM/uuuu"), fmt("uuuu/MM/dd")
    };

    private static final Map<String, String> ALIASES = new LinkedHashMap<>();
    static {
        for (String a : new String[]{"customer_id", "id", "cust_id", "customerid", "customer_no", "customer_number"})
            ALIASES.put(a, "customer_id");
        for (String a : new String[]{"full_name", "name", "customer_name", "fullname"})
            ALIASES.put(a, "full_name");
        for (String a : new String[]{"email", "email_address", "e_mail", "mail", "email_id"})
            ALIASES.put(a, "email");
        for (String a : new String[]{"phone", "phone_number", "mobile", "contact", "contact_no", "mobile_no"})
            ALIASES.put(a, "phone");
        ALIASES.put("city", "city");
        for (String a : new String[]{"amount", "total", "order_amount", "price"})
            ALIASES.put(a, "amount");
        for (String a : new String[]{"order_date", "date", "orderdate"})
            ALIASES.put(a, "order_date");
    }

    private RecordProcessor() { }

    private static DateTimeFormatter fmt(String p) {
        return DateTimeFormatter.ofPattern(p).withResolverStyle(ResolverStyle.STRICT);
    }

    /** "  Customer ID " -> "customer_id"; known synonyms map to the canonical column name. */
    public static String normalizeHeader(String h) {
        if (h == null) return "";
        String s = h.replace("\uFEFF", "").trim().toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "_").replaceAll("^_+|_+$", "");
        return ALIASES.getOrDefault(s, s);
    }

    public static Map<String, String> normalizeRow(Map<String, String> raw) {
        Map<String, String> out = new LinkedHashMap<>();
        for (Map.Entry<String, String> e : raw.entrySet()) {
            String k = normalizeHeader(e.getKey());
            String v = e.getValue() == null ? "" : e.getValue().trim();
            if (!k.isEmpty() && (!out.containsKey(k) || out.get(k).isEmpty())) out.put(k, v);
        }
        return out;
    }

    /** Validate + clean + transform one (already normalised) row. */
    public static Result process(Map<String, String> row) {
        Result r = new Result();
        String id = get(row, "customer_id");
        String name = get(row, "full_name");
        String email = get(row, "email");
        String phone = get(row, "phone");
        String city = get(row, "city");
        String amountStr = get(row, "amount");
        String dateStr = get(row, "order_date");

        // ---- VALIDATION (errors, missing required values, wrong formats) ----
        if (id.isEmpty()) r.errors.add("customer_id is missing");
        else if (id.length() > 50) r.errors.add("customer_id longer than 50 characters");

        if (name.isEmpty()) r.errors.add("full_name is missing");

        if (email.isEmpty()) r.errors.add("email is missing");
        else if (!EMAIL.matcher(email).matches()) r.errors.add("invalid email format: " + email);

        String phoneDigits = null;
        if (!phone.isEmpty()) {
            String d = phone.replaceAll("\\D", "");
            if (d.length() < 10 || d.length() > 13) r.errors.add("invalid phone number: " + phone);
            else phoneDigits = d;
        }

        BigDecimal amount = null;
        if (amountStr.isEmpty()) {
            amount = BigDecimal.ZERO.setScale(2);        // CLEANING: missing optional value -> default
            r.missingFilled++;
        } else {
            String c = amountStr.replaceAll("[,\\s\\u20B9$]", "");
            try {
                BigDecimal a = new BigDecimal(c);
                if (a.signum() < 0) r.errors.add("amount cannot be negative: " + amountStr);
                else amount = a.setScale(2, RoundingMode.HALF_UP);
            } catch (NumberFormatException ex) {
                r.errors.add("invalid amount: " + amountStr);
            }
        }

        LocalDate date = null;
        if (!dateStr.isEmpty()) {
            date = parseDate(dateStr);
            if (date == null) r.errors.add("invalid date format: " + dateStr);
        }

        if (city.isEmpty()) { city = "UNKNOWN"; r.missingFilled++; }   // CLEANING

        if (!r.errors.isEmpty()) return r;

        // ---- TRANSFORMATION (convert to the required target format) ----
        r.record = new Customer(id, titleCase(name), email.toLowerCase(Locale.ROOT), phoneDigits,
                city.equals("UNKNOWN") ? city : titleCase(city), amount, date);
        return r;
    }

    public static LocalDate parseDate(String s) {
        for (DateTimeFormatter f : DATE_FORMATS) {
            try { return LocalDate.parse(s, f); } catch (DateTimeParseException ignored) { }
        }
        return null;
    }

    public static String titleCase(String s) {
        StringBuilder sb = new StringBuilder();
        for (String w : s.trim().split("\\s+")) {
            if (w.isEmpty()) continue;
            if (sb.length() > 0) sb.append(' ');
            sb.append(Character.toUpperCase(w.charAt(0))).append(w.substring(1).toLowerCase(Locale.ROOT));
        }
        return sb.toString();
    }

    private static String get(Map<String, String> row, String k) {
        String v = row.get(k);
        return v == null ? "" : v.trim();
    }
}
