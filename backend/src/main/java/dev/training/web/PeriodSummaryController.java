package dev.training.web;

import dev.training.health.StepCalorieService;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Date;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

// 本人の記録を、期間（週・月など）でまとめる。体重の変化は、端末のタイムゾーンで期間を決める必要があるため、画面側で身体測定から求める
@RestController
@RequestMapping("/api/v1/statistics/summary")
public class PeriodSummaryController {
    // 長すぎる期間は集計の負荷が大きいので、1年（閏年を含む）までにする
    private static final long MAX_DAYS = 366;

    private final JdbcTemplate jdbc;
    private final StepCalorieService steps;

    public PeriodSummaryController(JdbcTemplate jdbc, StepCalorieService steps) {
        this.jdbc = jdbc;
        this.steps = steps;
    }

    @GetMapping
    Map<String, Object> summary(
            @RequestParam String from,
            @RequestParam String to,
            Authentication authentication) {
        LocalDate fromDate = ApiValues.date(from, "from");
        LocalDate toDate = ApiValues.date(to, "to");
        if (fromDate.isAfter(toDate) || ChronoUnit.DAYS.between(fromDate, toDate) >= MAX_DAYS) {
            throw ApiValues.invalid("from");
        }

        // 記録の数は、セットが無い記録も数える。セット数・トレーニング量は、ウォームアップを除く（消費カロリーは全セットの推定を足す）
        Map<String, Object> result = jdbc.query("""
                SELECT COUNT(DISTINCT s.id) AS session_count,
                       COUNT(DISTINCT s.training_date) AS training_days,
                       COUNT(CASE WHEN r.id IS NOT NULL AND r.set_type <> 'WARMUP' THEN 1 END) AS set_count,
                       COALESCE(SUM(CASE WHEN r.set_type <> 'WARMUP' AND r.reps IS NOT NULL AND r.weight_kg IS NOT NULL
                                         THEN r.weight_kg * r.reps ELSE 0 END), 0) AS volume,
                       SUM(c.estimated_calories_kcal) AS kcal,
                       COUNT(r.id) - COUNT(c.id) AS unestimated_sets
                FROM training_sessions s
                LEFT JOIN session_exercises se ON se.session_id = s.id
                LEFT JOIN set_records r ON r.session_exercise_id = se.id
                LEFT JOIN exercise_calorie_estimates c ON c.id = r.calorie_estimate_id
                WHERE s.user_id = ? AND s.training_date >= ? AND s.training_date <= ?
                """, row -> {
            row.next();
            Map<String, Object> values = new LinkedHashMap<>();
            values.put("from", fromDate.toString());
            values.put("to", toDate.toString());
            values.put("sessionCount", row.getInt("session_count"));
            values.put("trainingDays", row.getInt("training_days"));
            values.put("setCount", row.getInt("set_count"));
            values.put("volumeKg", row.getBigDecimal("volume").setScale(2, RoundingMode.HALF_UP));
            // 推定済みのセットが1つもなければ null（0kcalと区別する）
            BigDecimal kcal = row.getBigDecimal("kcal");
            values.put("estimatedCaloriesKcal", kcal == null ? null : kcal.setScale(2, RoundingMode.HALF_UP));
            values.put("hasUnestimatedSets", row.getInt("unestimated_sets") > 0);
            return values;
        }, userId(authentication.getName()), Date.valueOf(fromDate), Date.valueOf(toDate));
        // 取り込んだ歩数と、その消費カロリーの目安。トレーニングの推定とは別に数える（トレッドミルなどで重なる場合がある）
        long stepCount = 0;
        int stepDays = 0;
        BigDecimal stepKcal = null;
        for (StepCalorieService.Day day : steps.days(userId(authentication.getName()), fromDate, toDate)) {
            stepCount += day.steps();
            stepDays++;
            if (day.caloriesKcal() != null) {
                stepKcal = stepKcal == null ? day.caloriesKcal() : stepKcal.add(day.caloriesKcal());
            }
        }
        result.put("stepCount", stepCount);
        result.put("stepDays", stepDays);
        // 歩数が無い、または体重の測定が無くて計算できないときは null（0kcalと区別する）
        result.put("stepCaloriesKcal", stepKcal);
        return result;
    }

    private long userId(String username) {
        return jdbc.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, username);
    }
}
