package com.ingest.web;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/** A built-in demo REST API, so the "API source" can be shown even with no internet. */
@RestController
@RequestMapping("/api/sample")
public class SampleController {
    @GetMapping("/customers")
    public List<Map<String, Object>> customers() {
        return List.of(
                Map.of("customer_id", "API-001", "name", "meera nair", "email", "meera@example.com", "phone", "9876501234", "city", "kochi", "amount", 2500.5, "order_date", "2025-03-12"),
                Map.of("customer_id", "API-002", "name", "arjun rao", "email", "arjun@example.com", "phone", "9876505678", "city", "mysuru", "amount", 1800, "order_date", "2025-03-14"),
                Map.of("customer_id", "API-003", "name", "divya k", "email", "divya@example.com", "city", "hubballi", "amount", 920.75, "order_date", "2025-03-15"),
                Map.of("customer_id", "API-004", "name", "sunil p", "email", "not-an-email", "phone", "9876509999", "city", "udupi", "amount", 400, "order_date", "2025-03-16"),
                Map.of("customer_id", "API-005", "name", "", "email", "noname@example.com", "phone", "9876508888", "city", "mangaluru", "amount", 650, "order_date", "2025-03-17"),
                Map.of("customer_id", "API-006", "name", "ravi s", "email", "ravi@example.com", "phone", "9876507777", "city", "belagavi", "amount", "abc", "order_date", "2025-03-18"));
    }
}
