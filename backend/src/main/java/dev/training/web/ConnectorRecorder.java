package dev.training.web;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

// Claudeコネクタの「記録する」処理。種目名を標準種目に当て、消費カロリーを画面と同じ方法で推定し、
// 同じ日の記録があればその末尾に足す（無ければ新しい記録を作る）。途中で失敗したら全体を取り消す
@Service
class ConnectorRecorder {
    static final int DEFAULT_RPE = 6;
    static final int MAX_SETS_PER_EXERCISE = 50;

    private final JdbcTemplate jdbc;
    private final TrainingSessionController sessions;
    private final CalorieController calories;

    ConnectorRecorder(JdbcTemplate jdbc, TrainingSessionController sessions, CalorieController calories) {
        this.jdbc = jdbc;
        this.sessions = sessions;
        this.calories = calories;
    }

    // 入力の誤り（利用者に聞き直すべきこと）。Claudeにそのまま文章で返す
    static final class InputProblem extends RuntimeException {
        InputProblem(String message) {
            super(message);
        }
    }

    record Outcome(Map<String, Object> session, boolean appended, BigDecimal totalKcal, boolean caloriesSkippedForWeight) {}

    List<ExerciseNameMatcher.Exercise> catalog() {
        return jdbc.query(
                "SELECT id, name, exercise_code, category, record_type, calorie_enabled FROM exercises ORDER BY category, name, id",
                (row, index) -> new ExerciseNameMatcher.Exercise(row.getLong("id"), row.getString("name"),
                        row.getString("exercise_code"), row.getString("category"), row.getString("record_type"),
                        row.getBoolean("calorie_enabled")));
    }

    @Transactional
    Outcome record(long userId, LocalDate date, String note, boolean newSession, List<Map<String, Object>> exerciseInputs) {
        if (exerciseInputs.isEmpty() || exerciseInputs.size() > 30) {
            throw new InputProblem("exercises に1〜30種目を指定してください。");
        }
        List<ExerciseNameMatcher.Exercise> catalog = catalog();
        BigDecimal bodyWeightKg = latestBodyWeight(userId);

        // 先に全種目を確かめ、1つでも決まらなければ何も保存しない
        List<ExerciseNameMatcher.Exercise> matched = new ArrayList<>();
        List<String> noteHints = new ArrayList<>();
        List<String> problems = new ArrayList<>();
        for (Map<String, Object> input : exerciseInputs) {
            String name = input.get("exercise") instanceof String text ? text : "";
            ExerciseNameMatcher.Result result = ExerciseNameMatcher.match(name, catalog);
            noteHints.add(result.noteHint());
            if (result.found()) {
                matched.add(result.match());
            } else {
                matched.add(null);
                problems.add("「" + name + "」に当たる標準種目を決められません。候補: "
                        + String.join("、", result.candidates().stream().map(ExerciseNameMatcher.Exercise::name).toList()));
            }
        }
        if (!problems.isEmpty()) {
            throw new InputProblem(String.join("\n", problems)
                    + "\n記録していません。どの標準種目か利用者に確かめてから、正しい種目名でもう一度呼んでください。");
        }

        boolean skippedForWeight = false;
        BigDecimal totalKcal = BigDecimal.ZERO;
        List<Map<String, Object>> items = new ArrayList<>();
        for (int i = 0; i < exerciseInputs.size(); i++) {
            Map<String, Object> input = exerciseInputs.get(i);
            ExerciseNameMatcher.Exercise exercise = matched.get(i);
            List<Map<String, Object>> sets = expandSets(exercise, input.get("sets"));
            for (Map<String, Object> set : sets) {
                if (!exercise.calorieEnabled()) {
                    continue;
                }
                if (bodyWeightKg == null) {
                    skippedForWeight = true;
                    continue;
                }
                Map<String, Object> estimate = new LinkedHashMap<>();
                estimate.put("exerciseId", exercise.id());
                estimate.put("basis", "MINUTE".equals(exercise.recordType()) ? "MINUTE" : "REP");
                estimate.put("rpe", set.get("rpe") == null ? DEFAULT_RPE : set.get("rpe"));
                estimate.put("bodyWeightKg", bodyWeightKg);
                estimate.put("externalLoadKg", set.get("weightKg"));
                estimate.put("reps", set.get("reps"));
                estimate.put("durationSeconds", set.get("durationSeconds"));
                try {
                    CalorieController.SavedEstimate saved = calories.saveEstimate(userId, estimate);
                    set.put("calorieEstimateId", saved.id());
                    totalKcal = totalKcal.add(saved.calories());
                } catch (ApiException exception) {
                    // 推定できない組み合わせ（係数が無い等）は、画面と同じく推定なしで記録する
                }
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("exerciseId", exercise.id());
            // メモが無く、同じマシンの別の動作（アダクション等）で当てたときは動作名をメモに残す
            Object exerciseNote = input.get("note");
            if ((exerciseNote == null || String.valueOf(exerciseNote).isBlank()) && noteHints.get(i) != null) {
                exerciseNote = noteHints.get(i);
            }
            item.put("note", exerciseNote);
            item.put("sets", sets);
            items.add(item);
        }

        Long existing = newSession ? null : sessions.latestSessionIdOn(userId, date);
        Map<String, Object> session;
        if (existing == null) {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("trainingDate", date.toString());
            body.put("note", note);
            for (int i = 0; i < items.size(); i++) {
                items.get(i).put("displayOrder", i + 1);
            }
            body.put("exercises", items);
            session = sessions.createForUser(userId, body);
        } else {
            if (note != null && !note.isBlank()) {
                appendNote(existing, userId, note.trim());
            }
            session = sessions.appendForUser(existing, userId, items);
        }
        return new Outcome(session, existing != null, totalKcal.setScale(1, RoundingMode.HALF_UP), skippedForWeight);
    }

    // 「60kg×10回×3セット」は {weightKg:60, reps:10, count:3} で受け取り、同じセットを count 個に広げる
    private List<Map<String, Object>> expandSets(ExerciseNameMatcher.Exercise exercise, Object value) {
        if (!(value instanceof List<?> list) || list.isEmpty()) {
            throw new InputProblem(exercise.name() + " の sets がありません。");
        }
        boolean minutes = "MINUTE".equals(exercise.recordType());
        List<Map<String, Object>> sets = new ArrayList<>();
        for (Object element : list) {
            if (!(element instanceof Map<?, ?> raw)) {
                throw new InputProblem(exercise.name() + " の sets の形が正しくありません。");
            }
            int count = raw.get("count") == null ? 1 : positiveInt(raw.get("count"), exercise.name() + " の count");
            Map<String, Object> set = new LinkedHashMap<>();
            if (minutes) {
                if (raw.get("minutes") == null || raw.get("reps") != null) {
                    throw new InputProblem(exercise.name() + " は時間で記録する種目です。reps ではなく minutes（分）を指定してください。");
                }
                BigDecimal value2 = decimal(raw.get("minutes"), exercise.name() + " の minutes");
                int seconds = value2.multiply(BigDecimal.valueOf(60)).setScale(0, RoundingMode.HALF_UP).intValueExact();
                if (seconds < 1 || seconds > 86400) {
                    throw new InputProblem(exercise.name() + " の minutes は1440分以内で指定してください。");
                }
                set.put("durationSeconds", seconds);
            } else {
                if (raw.get("reps") == null || raw.get("minutes") != null) {
                    throw new InputProblem(exercise.name() + " は回数で記録する種目です。minutes ではなく reps（回数）を指定してください。");
                }
                int reps = positiveInt(raw.get("reps"), exercise.name() + " の reps");
                if (reps > 500) {
                    throw new InputProblem(exercise.name() + " の reps は500回以内で指定してください。");
                }
                set.put("reps", reps);
            }
            if (raw.get("weightKg") != null) {
                BigDecimal weight = decimal(raw.get("weightKg"), exercise.name() + " の weightKg");
                if (weight.compareTo(new BigDecimal("1000")) > 0) {
                    throw new InputProblem(exercise.name() + " の weightKg は1000kg以内で指定してください。");
                }
                set.put("weightKg", weight);
            }
            if (raw.get("rpe") != null) {
                int rpe = positiveInt(raw.get("rpe"), exercise.name() + " の rpe");
                if (rpe > 10) {
                    throw new InputProblem(exercise.name() + " の rpe は1〜10で指定してください。");
                }
                set.put("rpe", rpe);
            }
            for (int i = 0; i < count; i++) {
                sets.add(new LinkedHashMap<>(set));
            }
            if (sets.size() > MAX_SETS_PER_EXERCISE) {
                throw new InputProblem(exercise.name() + " のセット数は" + MAX_SETS_PER_EXERCISE + "以内にしてください。");
            }
        }
        return sets;
    }

    // 最新の体重（身体測定）。未登録なら null（消費カロリーは推定しない）
    private BigDecimal latestBodyWeight(long userId) {
        return jdbc.query("""
                SELECT m.measurement_value FROM body_measurements m
                JOIN measurement_types t ON t.id = m.measurement_type_id
                WHERE m.user_id = ? AND t.code = 'weight_kg'
                ORDER BY m.measured_at DESC, m.id DESC LIMIT 1
                """, (row, index) -> row.getBigDecimal(1), userId)
                .stream().findFirst()
                .filter(weight -> weight.compareTo(new BigDecimal("20")) >= 0 && weight.compareTo(new BigDecimal("300")) <= 0)
                .orElse(null);
    }

    private void appendNote(long sessionId, long userId, String note) {
        String current = jdbc.queryForObject("SELECT note FROM training_sessions WHERE id = ? AND user_id = ?",
                String.class, sessionId, userId);
        String merged = current == null || current.isBlank() ? note : current + "\n" + note;
        if (merged.length() > 1000) {
            throw new InputProblem("メモが長すぎます（記録のメモは合わせて1000文字まで）。");
        }
        jdbc.update("UPDATE training_sessions SET note = ? WHERE id = ? AND user_id = ?", merged, sessionId, userId);
    }

    private static int positiveInt(Object value, String label) {
        try {
            int number = new BigDecimal(String.valueOf(value)).intValueExact();
            if (number < 1) {
                throw new InputProblem(label + " は1以上の整数で指定してください。");
            }
            return number;
        } catch (NumberFormatException | ArithmeticException exception) {
            throw new InputProblem(label + " は1以上の整数で指定してください。");
        }
    }

    private static BigDecimal decimal(Object value, String label) {
        try {
            BigDecimal number = new BigDecimal(String.valueOf(value));
            if (number.signum() < 0) {
                throw new InputProblem(label + " は0以上で指定してください。");
            }
            return number;
        } catch (NumberFormatException exception) {
            throw new InputProblem(label + " は数値で指定してください。");
        }
    }
}
