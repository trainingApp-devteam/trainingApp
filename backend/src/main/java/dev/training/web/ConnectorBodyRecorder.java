package dev.training.web;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

// Claudeコネクタの「身体測定を記録する」処理。体重計アプリの画面などから読み取った複数の日時をまとめて登録する。
// 同じ項目の同じ分の測定があれば登録しない（同じ画像を送り直しても二重にならない）。
// 1件でも誤りがあれば何も保存しない
@Service
class ConnectorBodyRecorder {
    static final int MAX_MEASUREMENTS = 200;
    // ツールの引数の名前と、測定項目のコード
    private static final List<Field> FIELDS = List.of(
            new Field("weightKg", "weight_kg", "体重"), new Field("bodyFatPct", "body_fat_pct", "体脂肪率"));

    private final JdbcTemplate jdbc;

    ConnectorBodyRecorder(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private record Field(String argument, String code, String label) {}

    private record Type(long id, BigDecimal min, BigDecimal max) {}

    private record Entry(Field field, long typeId, Instant measuredAt, boolean timed, LocalDate date, BigDecimal value) {}

    record Outcome(int added, int alreadyRecorded, List<String> conflicts, LocalDate first, LocalDate last) {}

    @Transactional
    Outcome record(long userId, List<?> inputs, ZoneId zone) {
        if (inputs.isEmpty() || inputs.size() > MAX_MEASUREMENTS) {
            throw new ConnectorRecorder.InputProblem("measurements に1〜" + MAX_MEASUREMENTS + "件を指定してください。");
        }
        // 先に全件を確かめてから登録する
        List<Entry> entries = new ArrayList<>();
        for (Object input : inputs) {
            entries.addAll(parse(input, zone));
        }
        int added = 0;
        int alreadyRecorded = 0;
        List<String> conflicts = new ArrayList<>();
        for (Entry entry : entries) {
            List<BigDecimal> existing = existing(userId, entry, zone);
            // 時刻の指定が無いときは、同じ日の同じ値だけを登録済みとみなす
            if (existing.stream().anyMatch(value -> value.compareTo(entry.value()) == 0)) {
                alreadyRecorded++;
            } else if (entry.timed() && !existing.isEmpty()) {
                conflicts.add(entry.measuredAt().atZone(zone).toLocalDateTime() + " " + entry.field().label()
                        + ": 登録済み " + existing.get(0).stripTrailingZeros().toPlainString()
                        + " / 今回 " + entry.value().stripTrailingZeros().toPlainString());
            } else {
                jdbc.update("INSERT INTO body_measurements (user_id, measurement_type_id, measured_at, measurement_value) VALUES (?, ?, ?, ?)",
                        userId, entry.typeId(), Timestamp.from(entry.measuredAt()), entry.value());
                added++;
            }
        }
        LocalDate first = entries.stream().map(Entry::date).min(LocalDate::compareTo).orElseThrow();
        LocalDate last = entries.stream().map(Entry::date).max(LocalDate::compareTo).orElseThrow();
        return new Outcome(added, alreadyRecorded, conflicts, first, last);
    }

    private List<BigDecimal> existing(long userId, Entry entry, ZoneId zone) {
        Instant from = entry.timed() ? entry.measuredAt() : entry.date().atStartOfDay(zone).toInstant();
        Instant to = entry.timed() ? from.plus(1, ChronoUnit.MINUTES) : entry.date().plusDays(1).atStartOfDay(zone).toInstant();
        return jdbc.query("SELECT measurement_value FROM body_measurements "
                        + "WHERE user_id = ? AND measurement_type_id = ? AND measured_at >= ? AND measured_at < ?",
                (row, index) -> row.getBigDecimal(1), userId, entry.typeId(), Timestamp.from(from), Timestamp.from(to));
    }

    private List<Entry> parse(Object input, ZoneId zone) {
        if (!(input instanceof Map<?, ?> map)) {
            throw new ConnectorRecorder.InputProblem("measurements の形が正しくありません。");
        }
        LocalDate date;
        try {
            date = LocalDate.parse(String.valueOf(map.get("date")));
        } catch (DateTimeParseException exception) {
            throw new ConnectorRecorder.InputProblem("date は YYYY-MM-DD で指定してください。");
        }
        ZonedDateTime now = ZonedDateTime.now(zone);
        Object timeValue = map.get("time");
        boolean timed = timeValue != null && !String.valueOf(timeValue).isBlank();
        LocalTime time;
        if (timed) {
            try {
                time = LocalTime.parse(String.valueOf(timeValue)).truncatedTo(ChronoUnit.MINUTES);
            } catch (DateTimeParseException exception) {
                throw new ConnectorRecorder.InputProblem("time は HH:mm で指定してください。");
            }
        } else {
            // 時刻が分からないときは、今日なら今、過去の日なら正午にする
            time = date.equals(now.toLocalDate()) ? now.toLocalTime().truncatedTo(ChronoUnit.MINUTES) : LocalTime.NOON;
        }
        Instant measuredAt = date.atTime(time).atZone(zone).toInstant();
        if (date.isAfter(now.toLocalDate()) || measuredAt.isAfter(now.toInstant().plus(1, ChronoUnit.DAYS))) {
            throw new ConnectorRecorder.InputProblem("未来の日付には記録できません（" + date + "）。");
        }
        List<Entry> entries = new ArrayList<>();
        for (Field field : FIELDS) {
            Object raw = map.get(field.argument());
            if (raw == null) {
                continue;
            }
            Type type = type(field.code());
            BigDecimal value;
            try {
                value = new BigDecimal(String.valueOf(raw)).setScale(2, RoundingMode.HALF_UP);
            } catch (NumberFormatException exception) {
                throw new ConnectorRecorder.InputProblem(field.label() + " は数値で指定してください。");
            }
            if ((type.min() != null && value.compareTo(type.min()) < 0) || (type.max() != null && value.compareTo(type.max()) > 0)) {
                throw new ConnectorRecorder.InputProblem(
                        date + " の" + field.label() + " " + raw + " は範囲外です。読み取りを確かめてください。何も保存していません。");
            }
            entries.add(new Entry(field, type.id(), measuredAt, timed, date, value));
        }
        if (entries.isEmpty()) {
            throw new ConnectorRecorder.InputProblem(date + " に weightKg か bodyFatPct を指定してください。");
        }
        return entries;
    }

    private Type type(String code) {
        return jdbc.queryForObject("SELECT id, min_value, max_value FROM measurement_types WHERE code = ?",
                (row, index) -> new Type(row.getLong("id"), row.getBigDecimal("min_value"), row.getBigDecimal("max_value")), code);
    }
}
