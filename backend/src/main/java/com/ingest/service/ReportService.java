package com.ingest.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.ingest.extract.TextParsers;
import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.FontFactory;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/** REPORT step: builds report sections from the database and exports them as Excel or PDF. */
@Service
public class ReportService {
    private static final int PDF_ROW_LIMIT = 300;
    private static final int XLSX_ROW_LIMIT = 100_000;

    /** A titled table. */
    public record Section(String title, List<String> header, List<List<Object>> rows) { }

    private final JdbcTemplate jdbc;

    public ReportService(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    // ------------------------------------------------------------------ content
    public List<Section> jobSections(long jobId) {
        Map<String, Object> j = jdbc.queryForMap("SELECT * FROM ingestion_job WHERE id=?", jobId);
        List<Section> out = new ArrayList<>();
        out.add(new Section("Ingestion Summary - Job " + jobId, List.of("Field", "Value"), List.of(
                row("Source", j.get("source_name")), row("Source type", j.get("source_type")),
                row("Status", j.get("status")), row("Total records read", j.get("total_records")),
                row("Successfully processed (loaded)", j.get("loaded_records")),
                row("Failed records", j.get("failed_records")),
                row("Duplicate records skipped", j.get("duplicate_records")),
                row("Missing values filled", j.get("missing_filled")),
                row("Started", j.get("started_at")), row("Finished", j.get("finished_at")),
                row("Message", j.get("message")))));
        out.add(table("Failed Records", List.of("Row no", "Error reason", "Raw data"),
                "SELECT row_no, error_reason, raw_data FROM failed_record WHERE job_id=? ORDER BY row_no", jobId));
        List<String> payloads = jdbc.queryForList(
                "SELECT payload::text FROM ingested_record WHERE job_id=? ORDER BY id", String.class, jobId);
        java.util.LinkedHashSet<String> cols = new java.util.LinkedHashSet<>();
        List<Map<String, Object>> parsed = new ArrayList<>();
        for (String p : payloads) {
            try {
                Map<String, Object> m = TextParsers.MAPPER.readValue(p, new TypeReference<java.util.LinkedHashMap<String, Object>>() {});
                cols.addAll(m.keySet());
                parsed.add(m);
            } catch (Exception ignored) { }
        }
        List<String> header = cols.isEmpty() ? List.of("Status") : new ArrayList<>(cols);
        List<List<Object>> rows = new ArrayList<>();
        for (Map<String, Object> m : parsed) {
            List<Object> r = new ArrayList<>();
            for (String h : header) r.add(m.getOrDefault(h, ""));
            rows.add(r);
        }
        out.add(new Section("Successfully Processed Records", header, rows));
        out.add(table("Ingestion Log", List.of("Time", "Level", "Stage", "Message"),
                "SELECT logged_at, level, stage, message FROM ingestion_log WHERE job_id=? ORDER BY id", jobId));
        return out;
    }

    public List<Section> summarySections() {
        List<Section> out = new ArrayList<>();
        Map<String, Object> t = jdbc.queryForMap(
                "SELECT COUNT(*) AS jobs, COALESCE(SUM(total_records),0) AS total, COALESCE(SUM(loaded_records),0) AS loaded, "
              + "COALESCE(SUM(failed_records),0) AS failed, COALESCE(SUM(duplicate_records),0) AS dups FROM ingestion_job");
        out.add(new Section("Overall Summary", List.of("Field", "Value"), List.of(
                row("Total jobs", t.get("jobs")), row("Total records read", t.get("total")),
                row("Successfully processed", t.get("loaded")), row("Failed records", t.get("failed")),
                row("Duplicates skipped", t.get("dups")))));
        out.add(table("All Ingestion Jobs", List.of("Job", "Source", "Type", "Status", "Total", "Loaded", "Failed",
                        "Duplicates", "Started", "Finished"),
                "SELECT id, source_name, source_type, status, total_records, loaded_records, failed_records, "
              + "duplicate_records, started_at, finished_at FROM ingestion_job ORDER BY id DESC"));
        return out;
    }

    private Section table(String title, List<String> header, String sql, Object... args) {
        List<List<Object>> rows = new ArrayList<>();
        jdbc.query(sql + " LIMIT " + XLSX_ROW_LIMIT, rs -> {
            List<Object> r = new ArrayList<>();
            for (int i = 1; i <= header.size(); i++) r.add(rs.getObject(i));
            rows.add(r);
        }, args);
        return new Section(title, header, rows);
    }

    private static List<Object> row(Object... v) { return Arrays.asList(v); }

    // ------------------------------------------------------------------ Excel
    public byte[] toXlsx(List<Section> sections) throws IOException {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            CellStyle bold = wb.createCellStyle();
            org.apache.poi.ss.usermodel.Font f = wb.createFont();
            f.setBold(true);
            bold.setFont(f);
            int n = 0;
            for (Section s : sections) {
                n++;
                String name = (n + "-" + s.title()).replaceAll("[\\\\/?*\\[\\]:]", " ");
                Sheet sh = wb.createSheet(name.length() > 31 ? name.substring(0, 31) : name);
                Row h = sh.createRow(0);
                for (int c = 0; c < s.header().size(); c++) {
                    Cell cell = h.createCell(c);
                    cell.setCellValue(s.header().get(c));
                    cell.setCellStyle(bold);
                }
                int r = 1;
                for (List<Object> data : s.rows()) {
                    Row row = sh.createRow(r++);
                    for (int c = 0; c < data.size(); c++) {
                        Object v = data.get(c);
                        Cell cell = row.createCell(c);
                        if (v instanceof Number num) cell.setCellValue(num.doubleValue());
                        else cell.setCellValue(v == null ? "" : String.valueOf(v));
                    }
                }
                for (int c = 0; c < s.header().size(); c++) { sh.setColumnWidth(c, 6000); }
            }
            wb.write(out);
            return out.toByteArray();
        }
    }

    // ------------------------------------------------------------------ PDF
    public byte[] toPdf(String title, List<Section> sections) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document doc = new Document(PageSize.A4.rotate(), 30, 30, 30, 30);
        PdfWriter.getInstance(doc, out);
        doc.open();
        Font h1 = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 16);
        Font h2 = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 12);
        Font hd = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 8, Font.NORMAL, Color.WHITE);
        Font tx = FontFactory.getFont(FontFactory.HELVETICA, 8);
        doc.add(new Paragraph(title, h1));
        doc.add(new Paragraph(" "));
        for (Section s : sections) {
            doc.add(new Paragraph(s.title() + " (" + s.rows().size() + ")", h2));
            doc.add(new Paragraph(" ", tx));
            if (s.rows().isEmpty()) { doc.add(new Paragraph("No records.", tx)); doc.add(new Paragraph(" ")); continue; }
            PdfPTable t = new PdfPTable(s.header().size());
            t.setWidthPercentage(100);
            for (String col : s.header()) {
                PdfPCell c = new PdfPCell(new Phrase(col, hd));
                c.setBackgroundColor(new Color(31, 78, 121));
                c.setHorizontalAlignment(Element.ALIGN_LEFT);
                t.addCell(c);
            }
            t.setHeaderRows(1);
            int shown = 0;
            for (List<Object> data : s.rows()) {
                if (shown++ >= PDF_ROW_LIMIT) break;
                for (Object v : data) t.addCell(new PdfPCell(new Phrase(v == null ? "" : String.valueOf(v), tx)));
            }
            doc.add(t);
            if (s.rows().size() > PDF_ROW_LIMIT)
                doc.add(new Paragraph("Showing first " + PDF_ROW_LIMIT + " of " + s.rows().size()
                        + " rows - export to Excel for the full list.", tx));
            doc.add(new Paragraph(" "));
        }
        doc.close();
        return out.toByteArray();
    }
}
