package com.ingest;

import static org.junit.jupiter.api.Assertions.*;

import com.ingest.extract.FileExtractor;
import com.ingest.extract.TextParsers;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class TextParsersTest {
    @Test void csvHandlesBomQuotesAndBlankLines() throws Exception {      // UNT_EXT_01
        var rows = TextParsers.delimited("\uFEFFid,name\n1,\"Doe, John\"\n\n2,Amy\n".getBytes(StandardCharsets.UTF_8));
        assertEquals(2, rows.size());
        assertEquals("Doe, John", rows.get(0).get("name"));
    }

    @Test void pipeDelimitedTextIsDetected() throws Exception {           // UNT_EXT_02
        var rows = TextParsers.delimited("id|name\n1|A\n2|B".getBytes());
        assertEquals("B", rows.get(1).get("name"));
    }

    @Test void jsonArrayAndWrappedArray() throws Exception {              // UNT_EXT_03
        assertEquals("1", TextParsers.json("[{\"id\":1}]".getBytes()).get(0).get("id"));
        assertEquals("9", TextParsers.json("{\"data\":[{\"id\":9}]}".getBytes()).get(0).get("id"));
    }

    @Test void invalidJsonThrows() {                                      // UNT_EXT_04
        assertThrows(IOException.class, () -> TextParsers.json("[1,2]".getBytes()));
    }

    @Test void onlySelectAllowedForDatabaseSource() {                     // UNT_EXT_05
        assertThrows(IllegalArgumentException.class,
                () -> TextParsers.database("jdbc:postgresql://x/y", "u", "p", "DELETE FROM t"));
    }

    @Test void fileTypeDetection() {                                      // UNT_EXT_06
        assertEquals("EXCEL", FileExtractor.typeOf("a.XLSX"));
        assertEquals("PDF", FileExtractor.typeOf("a.pdf"));
        assertNull(FileExtractor.typeOf("a.exe"));
    }
}
