package dev.training.health;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Date;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

// 取り込んだ歩数の、消費カロリーの目安。トレーニングの推定と同じMET式 kcal = MET × 3.5 × 体重kg ÷ 200 × 分 を使い、
// 「分」は 歩数 ÷ 1分あたりの歩数。係数（MET・1分あたりの歩数）はDB（step_calorie_rates）にある。クライアントからkcalやMETを送らない。
// 体重は、その日（の終わり）以前で最新の体重の測定。それが無ければ、いちばん古い体重の測定。体重の測定が1つも無ければ、計算できない（null）
@Service
public class StepCalorieService {
    private static final BigDecimal MET_KCAL_FACTOR = new BigDecimal("3.5");
    private static final BigDecimal MET_DIVISOR = new BigDecimal("200");

    private final JdbcTemplate jdbc;

    public StepCalorieService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Rate(BigDecimal metValue, int stepsPerMinute) {
    }

    public record Day(LocalDate date, int steps, BigDecimal caloriesKcal) {
    }

    // 有効な係数のうち、適用開始日が最新のもの
    public Rate rate() {
        Map<String, Object> row = jdbc.queryForMap(
                "SELECT met_value, steps_per_minute FROM step_calorie_rates WHERE enabled = TRUE ORDER BY effective_from DESC, id DESC LIMIT 1");
        return new Rate((BigDecimal) row.get("met_value"), ((Number) row.get("steps_per_minute")).intValue());
    }

    // 歩数と体重から、消費カロリー（kcal、小数第2位）。体重が無いときは null
    public static BigDecimal estimate(long steps, BigDecimal weightKg, Rate rate) {
        if (weightKg == null) {
            return null;
        }
        return rate.metValue()
                .multiply(MET_KCAL_FACTOR)
                .multiply(weightKg)
                .divide(MET_DIVISOR, 8, RoundingMode.HALF_UP)
                .multiply(BigDecimal.valueOf(steps))
                .divide(BigDecimal.valueOf(rate.stepsPerMinute()), 2, RoundingMode.HALF_UP);
    }

    // 期間（from 含む〜to 含む）の、日ごとの歩数と消費カロリー。歩数のある日だけ、日付の古い順
    public List<Day> days(long userId, LocalDate from, LocalDate to) {
        Rate rate = rate();
        List<Weight> weights = weights(userId);
        List<Day> days = new ArrayList<>();
        jdbc.query("SELECT step_date, steps FROM daily_steps WHERE user_id = ? AND step_date >= ? AND step_date <= ? ORDER BY step_date",
                row -> {
                    LocalDate date = row.getDate("step_date").toLocalDate();
                    int steps = row.getInt("steps");
                    days.add(new Day(date, steps, estimate(steps, weightOn(weights, date), rate)));
                }, userId, Date.valueOf(from), Date.valueOf(to));
        return days;
    }

    // 体重の測定を、古い順に（時刻は UTC）
    private List<Weight> weights(long userId) {
        return jdbc.query("""
                SELECT bm.measured_at, bm.measurement_value
                FROM body_measurements bm
                JOIN measurement_types mt ON mt.id = bm.measurement_type_id
                WHERE bm.user_id = ? AND mt.code = 'weight_kg'
                ORDER BY bm.measured_at, bm.id
                """, (row, index) -> new Weight(row.getTimestamp("measured_at").toInstant().atZone(ZoneOffset.UTC).toLocalDateTime(),
                row.getBigDecimal("measurement_value")), userId);
    }

    private static BigDecimal weightOn(List<Weight> weights, LocalDate date) {
        if (weights.isEmpty()) {
            return null;
        }
        // その日の終わり（次の日の0時、UTC）より前の、最新の測定。無ければ、いちばん古い測定
        java.time.LocalDateTime endOfDay = date.plusDays(1).atStartOfDay();
        BigDecimal found = null;
        for (Weight weight : weights) {
            if (weight.measuredAt().isBefore(endOfDay)) {
                found = weight.kg();
            } else {
                break;
            }
        }
        return found != null ? found : weights.get(0).kg();
    }

    private record Weight(java.time.LocalDateTime measuredAt, BigDecimal kg) {
    }
}
