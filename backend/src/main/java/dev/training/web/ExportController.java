package dev.training.web;

import dev.training.health.StepCalorieService;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

// 本人のデータをCSVで返す。対象は認証済みの利用者だけで、他人のデータは含めない
@RestController
@RequestMapping("/api/v1/exports")
public class ExportController {
    // Excelで文字化けしないようにUTF-8のBOM（U+FEFF）を付ける
    private static final String BOM = String.valueOf((char) 0xFEFF);
    private static final String NEWLINE = "\r\n";

    private final JdbcTemplate jdbc;
    private final StepCalorieService steps;

    public ExportController(JdbcTemplate jdbc, StepCalorieService steps) {
        this.jdbc = jdbc;
        this.steps = steps;
    }

    @GetMapping("/training-sessions.csv")
    ResponseEntity<byte[]> trainingSessions(Authentication authentication) {
        long userId = userId(authentication.getName());
        List<List<Object>> rows = jdbc.query("""
                SELECT s.training_date, s.note, e.name, r.set_number, r.reps, r.duration_seconds, r.weight_kg, r.rpe,
                       c.estimated_calories_kcal, r.set_type
                FROM training_sessions s
                JOIN session_exercises se ON se.session_id = s.id
                JOIN exercises e ON e.id = se.exercise_id
                JOIN set_records r ON r.session_exercise_id = se.id
                LEFT JOIN exercise_calorie_estimates c ON c.id = r.calorie_estimate_id
                WHERE s.user_id = ?
                ORDER BY s.training_date, s.created_at, s.id, se.display_order, r.set_number
                """, (row, index) -> Arrays.asList(
                        row.getDate("training_date").toLocalDate().toString(),
                        row.getString("note"),
                        row.getString("name"),
                        row.getObject("set_number"),
                        row.getObject("reps"),
                        row.getObject("duration_seconds"),
                        row.getBigDecimal("weight_kg"),
                        row.getObject("rpe"),
                        row.getBigDecimal("estimated_calories_kcal"),
                        setTypeLabel(row.getString("set_type"))),
                userId);
        return csvResponse("training-sessions.csv",
                List.of("日付", "記録メモ", "種目名", "セット番号", "回数", "秒数", "重量kg", "RPE", "推定kcal", "種別"), rows);
    }

    private static String setTypeLabel(String setType) {
        return switch (setType) {
            case "WARMUP" -> "ウォームアップ";
            case "DROP" -> "ドロップ";
            default -> "通常";
        };
    }

    // 取り込んだ歩数（1日1行）と、消費カロリーの目安
    @GetMapping("/daily-steps.csv")
    ResponseEntity<byte[]> dailySteps(Authentication authentication) {
        long userId = userId(authentication.getName());
        List<List<Object>> rows = new ArrayList<>();
        for (StepCalorieService.Day day : steps.days(userId, LocalDate.of(2000, 1, 1), LocalDate.of(2999, 12, 31))) {
            rows.add(Arrays.asList(day.date().toString(), day.steps(), day.caloriesKcal()));
        }
        return csvResponse("daily-steps.csv", List.of("日付", "歩数", "推定消費kcal"), rows);
    }

    @GetMapping("/body-measurements.csv")
    ResponseEntity<byte[]> bodyMeasurements(Authentication authentication) {
        long userId = userId(authentication.getName());
        List<List<Object>> rows = jdbc.query("""
                SELECT bm.measured_at, mt.name, bm.measurement_value, mt.unit
                FROM body_measurements bm
                JOIN measurement_types mt ON mt.id = bm.measurement_type_id
                WHERE bm.user_id = ?
                ORDER BY bm.measured_at, bm.id
                """, (row, index) -> Arrays.asList(
                        row.getTimestamp("measured_at").toInstant().toString(),
                        row.getString("name"),
                        row.getBigDecimal("measurement_value"),
                        row.getString("unit")),
                userId);
        return csvResponse("body-measurements.csv", List.of("測定日時", "項目名", "値", "単位"), rows);
    }

    private static ResponseEntity<byte[]> csvResponse(String filename, List<?> header, List<List<Object>> rows) {
        List<String> lines = new ArrayList<>();
        lines.add(line(header));
        rows.forEach(row -> lines.add(line(row)));
        byte[] body = (BOM + String.join("", lines)).getBytes(StandardCharsets.UTF_8);
        return ResponseEntity.ok()
                .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(filename).build().toString())
                .body(body);
    }

    private static String line(List<?> values) {
        return values.stream().map(ExportController::cell).collect(Collectors.joining(",")) + NEWLINE;
    }

    // CSVの1セット。先頭が数式として解釈される記号なら先頭に ' を付けて無効化し（CSVインジェクション対策）、
    // 引用符・カンマ・改行を含む値はダブルクォートで囲んで引用符を二重にする（RFC 4180）
    static String cell(Object value) {
        if (value == null) {
            return "";
        }
        String text = value instanceof BigDecimal decimal ? decimal.toPlainString() : value.toString();
        if (!text.isEmpty() && "=+-@\t\r".indexOf(text.charAt(0)) >= 0) {
            text = "'" + text;
        }
        if (text.contains("\"") || text.contains(",") || text.contains("\n") || text.contains("\r")) {
            return "\"" + text.replace("\"", "\"\"") + "\"";
        }
        return text;
    }

    private long userId(String username) {
        return jdbc.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, username);
    }
}
