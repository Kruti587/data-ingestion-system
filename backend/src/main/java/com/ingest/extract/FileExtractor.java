package com.ingest.extract;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.FormulaEvaluator;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** EXTRACTION step: turns any supported source into a list of raw rows (column name -> text). */
public final class FileExtractor {
    private FileExtractor() { }

    /** Returns CSV, EXCEL, JSON, TXT, PDF or null when the extension is not supported. */
    public static String typeOf(String fileName) {
        String n = fileName == null ? "" : fileName.toLowerCase(Locale.ROOT);
        if (n.endsWith(".csv")) return "CSV";
        if (n.endsWith(".xlsx") || n.endsWith(".xls")) return "EXCEL";
        if (n.endsWith(".json")) return "JSON";
        if (n.endsWith(".txt")) return "TXT";
        if (n.endsWith(".pdf")) return "PDF";
        return null;
    }

    public static List<Map<String, String>> extract(String type, byte[] data) throws Exception {
        switch (type) {
            case "CSV":
            case "TXT":   return TextParsers.delimited(data);
            case "JSON":  return TextParsers.json(data);
            case "EXCEL": return excel(data);
            case "PDF":   return pdf(data);
            default: throw new IllegalArgumentException("Unsupported source type: " + type);
        }
    }

    static List<Map<String, String>> excel(byte[] data) throws IOException {
        List<Map<String, String>> rows = new ArrayList<>();
        try (Workbook wb = WorkbookFactory.create(new ByteArrayInputStream(data))) {
            Sheet sheet = wb.getSheetAt(0);
            DataFormatter fmt = new DataFormatter(Locale.ENGLISH);
            FormulaEvaluator ev = wb.getCreationHelper().createFormulaEvaluator();
            List<String> headers = null;
            for (Row row : sheet) {
                int last = row.getLastCellNum();
                if (last < 0) continue;
                List<String> vals = new ArrayList<>();
                boolean allEmpty = true;
                for (int c = 0; c < last; c++) {
                    String v = cellText(row.getCell(c, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL), fmt, ev);
                    if (!v.isEmpty()) allEmpty = false;
                    vals.add(v);
                }
                if (allEmpty) continue;
                if (headers == null) { headers = vals; continue; }   // first non-empty row = header
                Map<String, String> m = new LinkedHashMap<>();
                for (int i = 0; i < headers.size(); i++) m.put(headers.get(i), i < vals.size() ? vals.get(i) : "");
                rows.add(m);
            }
        }
        return rows;
    }

    private static String cellText(Cell cell, DataFormatter fmt, FormulaEvaluator ev) {
        if (cell == null) return "";
        if (cell.getCellType() == CellType.NUMERIC && DateUtil.isCellDateFormatted(cell)) {
            return cell.getLocalDateTimeCellValue().toLocalDate().toString();   // ISO date
        }
        return fmt.formatCellValue(cell, ev).trim();
    }

    static List<Map<String, String>> pdf(byte[] data) throws IOException {
        try (PDDocument doc = PDDocument.load(data)) {
            String text = new PDFTextStripper().getText(doc);
            return TextParsers.delimitedText(text);       // text PDFs holding delimited tables
        }
    }

    /** REST API source: GET a URL that returns JSON (array of objects). */
    public static List<Map<String, String>> api(String url) throws Exception {
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://")))
            throw new IllegalArgumentException("API URL must start with http:// or https://");
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .followRedirects(HttpClient.Redirect.NORMAL).build();
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(30)).header("Accept", "application/json").GET().build();
        HttpResponse<byte[]> resp = client.send(req, HttpResponse.BodyHandlers.ofByteArray());
        if (resp.statusCode() / 100 != 2) throw new IOException("API returned HTTP " + resp.statusCode());
        return TextParsers.json(resp.body());
    }
}
