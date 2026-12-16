package com.ingest;

import static org.junit.jupiter.api.Assertions.*;

import com.ingest.core.RecordProcessor;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class RecordProcessorTest {
    private static Map<String, String> row(String... kv) {
        Map<String, String> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put(kv[i], kv[i + 1]);
        return RecordProcessor.normalizeRow(m);
    }

    @Test void validRowIsTransformed() {                                  // UNT_VAL_01
        var r = RecordProcessor.process(row("Customer ID", "C1", "NAME", "  rAVI kumar ", "E-mail", "Ravi@Test.COM",
                "Mobile", "+91 98450-12345", "City", "bengaluru", "Total", "1,200.5", "Date", "15/01/2024"));
        assertTrue(r.ok());
        assertEquals("Ravi Kumar", r.record.fullName());
        assertEquals("ravi@test.com", r.record.email());
        assertEquals("919845012345", r.record.phone());
        assertEquals("1200.50", r.record.amount().toString());
        assertEquals("2024-01-15", r.record.orderDate().toString());
    }

    @Test void missingOptionalValuesAreFilled() {                         // UNT_CLN_01
        var r = RecordProcessor.process(row("id", "C2", "name", "A B", "email", "a@b.in"));
        assertTrue(r.ok());
        assertEquals(2, r.missingFilled);
        assertEquals("UNKNOWN", r.record.city());
        assertEquals("0.00", r.record.amount().toString());
    }

    @Test void invalidRowReportsEveryError() {                            // UNT_VAL_02
        var r = RecordProcessor.process(row("id", "", "name", "", "email", "bad@", "phone", "123",
                "amount", "abc", "date", "31/02/2024"));
        assertFalse(r.ok());
        assertEquals(6, r.errors.size());
    }

    @Test void negativeAmountRejected() {                                 // UNT_VAL_03
        assertFalse(RecordProcessor.process(row("id", "C3", "name", "X", "email", "x@y.com", "amount", "-5")).ok());
    }
}
