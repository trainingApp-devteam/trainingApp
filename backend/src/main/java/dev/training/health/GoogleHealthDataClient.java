package dev.training.health;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

// Google Health API（体重・身長・歩数の読み取り）との通信。テストでは、通信しない実装に差し替える
public interface GoogleHealthDataClient {
    // from 以降の体重の測定（新しい順・古い順は問わない）
    List<WeightSample> listWeights(String accessToken, Instant from);

    // 最新の身長（cm、小数第1位）。登録が無ければ空
    Optional<BigDecimal> latestHeightCm(String accessToken);

    // from（含む）〜 toExclusive（含まない）の1日ごとの歩数。ローカル日付（利用者のタイムゾーン）で数える
    List<DaySteps> dailySteps(String accessToken, LocalDate from, LocalDate toExclusive);

    record WeightSample(Instant time, BigDecimal kg) {
    }

    record DaySteps(LocalDate date, long steps) {
    }

    // Google Health に、この Google アカウントが登録されていない（Fitbit／Google Health への登録が必要）
    class NotLinkedException extends RuntimeException {
        public NotLinkedException() {
            super("The account is not linked to Google Health.");
        }
    }

    // Google Health API の呼び出しに失敗した（通信エラー、想定外の応答など）
    class UpstreamException extends RuntimeException {
        public UpstreamException(String message, Throwable cause) {
            super(message, cause);
        }
    }
}
