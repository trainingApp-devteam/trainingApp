package dev.training.web;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Date;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

// 本人の記録を種目のカテゴリー（部位）ごとに集計する。カテゴリーが無い種目は「その他」にまとめる
@RestController
@RequestMapping("/api/v1/statistics/categories")
public class CategoryStatisticsController {
    private final JdbcTemplate jdbc;

    public CategoryStatisticsController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // 記録がある部位だけを返す。並びはセット数の多い順、同数なら部位名
    @GetMapping
    List<Map<String, Object>> categories(
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            Authentication authentication) {
        LocalDate fromDate = from == null ? null : ApiValues.date(from, "from");
        LocalDate toDate = to == null ? null : ApiValues.date(to, "to");
        if (fromDate != null && toDate != null && fromDate.isAfter(toDate)) {
            throw ApiValues.invalid("from");
        }

        StringBuilder sql = new StringBuilder("""
                SELECT COALESCE(e.category, 'その他') AS category,
                       COUNT(DISTINCT s.id) AS session_count,
                       COUNT(r.id) AS set_count,
                       SUM(COALESCE(r.reps, 0)) AS total_reps,
                       SUM(COALESCE(r.duration_seconds, 0)) AS total_seconds,
                       COALESCE(SUM(CASE WHEN r.set_type <> 'WARMUP' AND r.reps IS NOT NULL AND r.weight_kg IS NOT NULL THEN r.weight_kg * r.reps ELSE 0 END), 0) AS volume
                FROM training_sessions s
                JOIN session_exercises se ON se.session_id = s.id
                JOIN exercises e ON e.id = se.exercise_id
                JOIN set_records r ON r.session_exercise_id = se.id
                WHERE s.user_id = ?
                """);
        List<Object> parameters = new ArrayList<>(List.of(userId(authentication.getName())));
        if (fromDate != null) {
            sql.append(" AND s.training_date >= ?");
            parameters.add(Date.valueOf(fromDate));
        }
        if (toDate != null) {
            sql.append(" AND s.training_date <= ?");
            parameters.add(Date.valueOf(toDate));
        }
        sql.append(" GROUP BY COALESCE(e.category, 'その他')");

        List<Map<String, Object>> categories = new ArrayList<>(jdbc.query(sql.toString(), (row, index) -> {
            Map<String, Object> category = new LinkedHashMap<>();
            category.put("category", row.getString("category"));
            category.put("sessionCount", row.getInt("session_count"));
            category.put("setCount", row.getInt("set_count"));
            category.put("totalReps", row.getInt("total_reps"));
            category.put("totalDurationSeconds", row.getInt("total_seconds"));
            category.put("volumeKg", scale(row.getBigDecimal("volume")));
            return category;
        }, parameters.toArray()));
        // DBの照合順序によって並びが変わらないよう、部位名の順はJavaで決める
        categories.sort(Comparator.<Map<String, Object>>comparingInt(category -> (Integer) category.get("setCount"))
                .reversed()
                .thenComparing(category -> (String) category.get("category")));
        return categories;
    }

    private static BigDecimal scale(BigDecimal value) {
        return value.setScale(2, RoundingMode.HALF_UP);
    }

    private long userId(String username) {
        return jdbc.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, username);
    }
}
