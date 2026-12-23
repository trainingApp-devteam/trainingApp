package dev.training.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;

class LoginRateLimiterTest {
    private final AtomicLong now = new AtomicLong(1_000_000);
    // ユーザー名は3回、接続元は5回で止める。窓は10分
    private final LoginRateLimiter limiter = new LoginRateLimiter(3, 5, Duration.ofMinutes(10), now::get);

    @Test
    void blocksTheUsernameAfterTheLimitAndReportsHowLongToWait() {
        for (int i = 0; i < 3; i++) {
            assertEquals(0, limiter.retryAfterSeconds("taro", "10.0.0." + i));
            limiter.recordFailure("taro", "10.0.0." + i);
        }

        // 接続元を変えても、同じユーザー名は止まったまま
        assertEquals(600, limiter.retryAfterSeconds("taro", "10.9.9.9"));
        // 別のユーザー名は影響を受けない
        assertEquals(0, limiter.retryAfterSeconds("hanako", "10.9.9.9"));

        now.addAndGet(Duration.ofMinutes(4).toMillis());
        assertEquals(360, limiter.retryAfterSeconds("taro", "10.9.9.9"));
    }

    @Test
    void allowsTheLoginAgainOnceTheWindowHasPassed() {
        for (int i = 0; i < 3; i++) {
            limiter.recordFailure("taro", "10.0.0.1");
        }
        assertTrue(limiter.retryAfterSeconds("taro", "10.0.0.1") > 0);

        now.addAndGet(Duration.ofMinutes(10).toMillis());
        assertEquals(0, limiter.retryAfterSeconds("taro", "10.0.0.1"));
    }

    @Test
    void blocksTheClientAfterTooManyFailuresAcrossUsernames() {
        for (int i = 0; i < 5; i++) {
            limiter.recordFailure("user" + i, "192.168.1.5");
        }

        // どのユーザー名も3回未満だが、同じ接続元からの失敗が5回に達した
        assertTrue(limiter.retryAfterSeconds("another", "192.168.1.5") > 0);
        assertEquals(0, limiter.retryAfterSeconds("another", "192.168.1.6"));
    }

    @Test
    void forgetsTheFailuresOfAUsernameAfterASuccessfulLogin() {
        limiter.recordFailure("taro", "10.0.0.1");
        limiter.recordFailure("taro", "10.0.0.1");
        limiter.recordSuccess("taro");
        limiter.recordFailure("taro", "10.0.0.1");

        assertEquals(0, limiter.retryAfterSeconds("taro", "10.0.0.2"));
    }
}
