package dev.training.web;

import dev.training.health.StepCalorieService;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

// Google Healthから取り込んだ本人の歩数と、その消費カロリーの目安（体重と、DBの係数から、サーバーが計算する）
@RestController
@RequestMapping("/api/v1/statistics/steps")
public class StepStatisticsController {
    // 長すぎる期間は避ける（1年。閏年を含む）
    private static final long MAX_DAYS = 366;

    private final StepCalorieService steps;
    private final JdbcTemplate jdbc;

    public StepStatisticsController(StepCalorieService steps, JdbcTemplate jdbc) {
        this.steps = steps;
        this.jdbc = jdbc;
    }

    @GetMapping
    Map<String, Object> list(@RequestParam String from, @RequestParam String to, Authentication authentication) {
        LocalDate fromDate = ApiValues.date(from, "from");
        LocalDate toDate = ApiValues.date(to, "to");
        if (fromDate.isAfter(toDate) || ChronoUnit.DAYS.between(fromDate, toDate) >= MAX_DAYS) {
            throw ApiValues.invalid("from");
        }
        long userId = jdbc.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, authentication.getName());

        List<StepCalorieService.Day> days = steps.days(userId, fromDate, toDate);
        StepCalorieService.Rate rate = steps.rate();
        List<Map<String, Object>> points = new ArrayList<>();
        long totalSteps = 0;
        BigDecimal totalKcal = null;
        for (StepCalorieService.Day day : days) {
            Map<String, Object> point = new LinkedHashMap<>();
            point.put("date", day.date().toString());
            point.put("steps", day.steps());
            point.put("estimatedCaloriesKcal", day.caloriesKcal());
            points.add(point);
            totalSteps += day.steps();
            if (day.caloriesKcal() != null) {
                totalKcal = totalKcal == null ? day.caloriesKcal() : totalKcal.add(day.caloriesKcal());
            }
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("from", fromDate.toString());
        result.put("to", toDate.toString());
        result.put("days", points);
        result.put("totalSteps", totalSteps);
        // 体重の測定が無く、どの日も計算できないときは null（0kcalと区別する）
        result.put("totalCaloriesKcal", totalKcal);
        Map<String, Object> rateInfo = new LinkedHashMap<>();
        rateInfo.put("metValue", rate.metValue());
        rateInfo.put("stepsPerMinute", rate.stepsPerMinute());
        result.put("rate", rateInfo);
        return result;
    }
}
