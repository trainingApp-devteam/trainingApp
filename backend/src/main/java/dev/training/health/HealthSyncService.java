package dev.training.health;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import dev.training.web.ApiException;

// Google Health から、体重・身長・歩数を取り込む。通信（時間がかかる）はDBのトランザクションの外で行い、書き込みだけを1つのトランザクションにする
@Service
public class HealthSyncService {
    // 最初の取り込みで、さかのぼる期間
    private static final int FIRST_WEIGHT_DAYS = 365;
    private static final int FIRST_STEPS_DAYS = 90;
    // 2回目以降は、前回の取り込みの少し前から取り直す（その日の歩数は、取り込んだあとにも増えるため）
    private static final int OVERLAP_DAYS = 3;
    // さかのぼる期間の上限（前回から長く空いても、これ以上は取り込まない）
    private static final int MAX_DAYS = 365;
    private static final int MAX_DAILY_STEPS = 1_000_000;
    static final String SOURCE = "GOOGLE";

    private final JdbcTemplate jdbc;
    private final HealthTokenCipher cipher;
    private final GoogleHealthClient auth;
    private final GoogleHealthDataClient data;
    private final TransactionTemplate transaction;
    // 同じ利用者の取り込みが同時に走らないようにする（サーバーは1台）
    private final Map<Long, Object> locks = new ConcurrentHashMap<>();

    public HealthSyncService(JdbcTemplate jdbc, HealthTokenCipher cipher, GoogleHealthClient auth, GoogleHealthDataClient data,
            PlatformTransactionManager transactionManager) {
        this.jdbc = jdbc;
        this.cipher = cipher;
        this.auth = auth;
        this.data = data;
        this.transaction = new TransactionTemplate(transactionManager);
    }

    public Map<String, Object> sync(long userId) {
        synchronized (locks.computeIfAbsent(userId, key -> new Object())) {
            return doSync(userId);
        }
    }

    private Map<String, Object> doSync(long userId) {
        Connection connection = loadConnection(userId);
        String accessToken;
        try {
            accessToken = auth.refreshAccessToken(cipher.decrypt(connection.encryptedToken()));
        } catch (GoogleHealthClient.GoogleAuthException | IllegalStateException e) {
            // トークンが失効した（アクセスの取り消し、テスト状態の期限切れ）、または鍵が変わって復号できない。連携をやり直してもらう
            jdbc.update("DELETE FROM health_connections WHERE user_id = ? AND provider = ?", userId, HealthConnectionService.PROVIDER);
            throw new ApiException(HttpStatus.CONFLICT, "HEALTH_RECONNECT_REQUIRED",
                    "Google Healthとの連携が切れました。アカウント画面で、もう一度連携してください。", null);
        }

        Instant now = Instant.now();
        LocalDate today = now.atZone(ZoneOffset.UTC).toLocalDate();
        Instant lastSynced = connection.lastSyncedAt();
        Instant weightFrom = lastSynced == null
                ? now.minus(FIRST_WEIGHT_DAYS, ChronoUnit.DAYS)
                : laterOf(lastSynced.minus(OVERLAP_DAYS, ChronoUnit.DAYS), now.minus(MAX_DAYS, ChronoUnit.DAYS));
        LocalDate stepsFrom = lastSynced == null
                ? today.minusDays(FIRST_STEPS_DAYS)
                : laterOf(lastSynced.atZone(ZoneOffset.UTC).toLocalDate().minusDays(OVERLAP_DAYS), today.minusDays(MAX_DAYS));

        List<GoogleHealthDataClient.WeightSample> weights;
        java.util.Optional<BigDecimal> height;
        List<GoogleHealthDataClient.DaySteps> steps;
        try {
            weights = data.listWeights(accessToken, weightFrom);
            height = data.latestHeightCm(accessToken);
            // 終わりは、時差でまだ「明日」の利用者がいても取りこぼさないよう、余裕を持たせる（データの無い日は返らない）
            steps = data.dailySteps(accessToken, stepsFrom, today.plusDays(2));
        } catch (GoogleHealthDataClient.NotLinkedException e) {
            throw new ApiException(HttpStatus.CONFLICT, "HEALTH_ACCOUNT_NOT_LINKED",
                    "このGoogleアカウントは、Google Healthに登録されていません。https://fitbit.google.com/auth/signup で登録してから、もう一度お試しください。", null);
        } catch (GoogleHealthDataClient.UpstreamException e) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "HEALTH_UPSTREAM_ERROR",
                    "Google Healthからデータを取得できませんでした。しばらくしてから、もう一度お試しください。", null);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        transaction.executeWithoutResult(status -> {
            result.put("weightsImported", importWeights(userId, weights));
            Map<String, Object> heightResult = importHeight(userId, height.orElse(null));
            result.put("heightCm", heightResult.get("heightCm"));
            result.put("heightApplied", heightResult.get("applied"));
            result.put("stepDays", importSteps(userId, steps));
            jdbc.update("UPDATE health_connections SET last_synced_at = ? WHERE user_id = ? AND provider = ?",
                    Timestamp.from(now), userId, HealthConnectionService.PROVIDER);
        });
        result.put("syncedAt", now.toString());
        return result;
    }

    // 体重を、測定時刻を取り込み元のIDにして、まだ取り込んでいないものだけ追加する。測定項目の範囲（マスタ）を外れた値は飛ばす
    private int importWeights(long userId, List<GoogleHealthDataClient.WeightSample> weights) {
        if (weights.isEmpty()) {
            return 0;
        }
        Map<String, Object> type = jdbc.queryForMap("SELECT id, min_value, max_value FROM measurement_types WHERE code = 'weight_kg'");
        long typeId = ((Number) type.get("id")).longValue();
        BigDecimal min = (BigDecimal) type.get("min_value");
        BigDecimal max = (BigDecimal) type.get("max_value");
        // 取得した点の中で最も古い時刻から、取り込み済みのIDを調べる（取得の範囲と、API側の絞り込みがずれても、二重に登録しない）
        Instant earliest = weights.stream().map(GoogleHealthDataClient.WeightSample::time).min(Instant::compareTo).orElseThrow();
        Set<String> existing = new HashSet<>(jdbc.queryForList(
                "SELECT external_id FROM body_measurements WHERE user_id = ? AND source = ? AND measured_at >= ?",
                String.class, userId, SOURCE, Timestamp.from(earliest)));
        int imported = 0;
        for (GoogleHealthDataClient.WeightSample sample : weights) {
            String externalId = sample.time().toString();
            if (existing.contains(externalId)
                    || (min != null && sample.kg().compareTo(min) < 0) || (max != null && sample.kg().compareTo(max) > 0)) {
                continue;
            }
            jdbc.update("INSERT INTO body_measurements (user_id, measurement_type_id, measured_at, measurement_value, source, external_id) VALUES (?, ?, ?, ?, ?, ?)",
                    userId, typeId, Timestamp.from(sample.time()), sample.kg(), SOURCE, externalId);
            existing.add(externalId);
            imported++;
        }
        return imported;
    }

    // 身長は、アカウントにまだ登録されていないときだけ反映する（登録済みの値は上書きしない）
    private Map<String, Object> importHeight(long userId, BigDecimal heightCm) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("heightCm", heightCm);
        boolean applied = false;
        if (heightCm != null && heightCm.compareTo(new BigDecimal("50")) >= 0 && heightCm.compareTo(new BigDecimal("300")) <= 0) {
            applied = jdbc.update("UPDATE users SET height_cm = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ? AND height_cm IS NULL",
                    heightCm, userId) > 0;
        }
        result.put("applied", applied);
        return result;
    }

    // 歩数は、その日の値で上書きする（取り込んだあとにも増えるため）
    private int importSteps(long userId, List<GoogleHealthDataClient.DaySteps> steps) {
        int days = 0;
        for (GoogleHealthDataClient.DaySteps day : steps) {
            int count = (int) Math.max(0, Math.min(day.steps(), MAX_DAILY_STEPS));
            int updated = jdbc.update("UPDATE daily_steps SET steps = ?, source = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE user_id = ? AND step_date = ?",
                    count, SOURCE, userId, java.sql.Date.valueOf(day.date()));
            if (updated == 0) {
                jdbc.update("INSERT INTO daily_steps (user_id, step_date, steps, source) VALUES (?, ?, ?, ?)",
                        userId, java.sql.Date.valueOf(day.date()), count, SOURCE);
            }
            days++;
        }
        return days;
    }

    private Connection loadConnection(long userId) {
        List<Connection> connections = jdbc.query(
                "SELECT refresh_token_encrypted, last_synced_at FROM health_connections WHERE user_id = ? AND provider = ?",
                (row, index) -> {
                    Timestamp synced = row.getTimestamp("last_synced_at");
                    return new Connection(row.getString("refresh_token_encrypted"), synced == null ? null : synced.toInstant());
                }, userId, HealthConnectionService.PROVIDER);
        if (connections.isEmpty()) {
            throw new ApiException(HttpStatus.CONFLICT, "HEALTH_NOT_CONNECTED", "Google Healthと連携していません。", null);
        }
        return connections.get(0);
    }

    private static Instant laterOf(Instant a, Instant b) {
        return a.isAfter(b) ? a : b;
    }

    private static LocalDate laterOf(LocalDate a, LocalDate b) {
        return a.isAfter(b) ? a : b;
    }

    private record Connection(String encryptedToken, Instant lastSyncedAt) {
    }
}
