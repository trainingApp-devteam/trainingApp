package dev.training.security;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

// ログインの失敗回数を、ユーザー名ごと・接続元ごとに数えて、総当たりを防ぐ（設計書: セキュリティ設計 3章）。
// 一定時間（window）の失敗が上限に達したら、残りの時間はログインを受け付けない。成功すると、そのユーザー名の失敗は数え直す。
// 数えるのはメモリ上（サーバーを再起動すると消える）。無料プランのDBへ書き込みを増やさないため、DBには保存しない
@Component
public class LoginRateLimiter {
    // 攻撃者が大量の別名で試しても、メモリが増え続けないようにする上限
    private static final int MAX_TRACKED_KEYS = 10_000;

    private final int maxFailuresPerUser;
    private final int maxFailuresPerIp;
    private final long windowMillis;
    private final LongSupplier clock;
    private final Map<String, Deque<Long>> failures = new ConcurrentHashMap<>();

    @Autowired
    public LoginRateLimiter(
            @Value("${trainingapp.login-rate-limit.max-failures-per-user:10}") int maxFailuresPerUser,
            @Value("${trainingapp.login-rate-limit.max-failures-per-ip:30}") int maxFailuresPerIp,
            @Value("${trainingapp.login-rate-limit.window:15m}") Duration window) {
        this(maxFailuresPerUser, maxFailuresPerIp, window, System::currentTimeMillis);
    }

    LoginRateLimiter(int maxFailuresPerUser, int maxFailuresPerIp, Duration window, LongSupplier clock) {
        this.maxFailuresPerUser = maxFailuresPerUser;
        this.maxFailuresPerIp = maxFailuresPerIp;
        this.windowMillis = window.toMillis();
        this.clock = clock;
    }

    // 上限に達していれば、再び試せるまでの秒数を返す。受け付けてよいときは 0
    public long retryAfterSeconds(String username, String ip) {
        long now = clock.getAsLong();
        long wait = Math.max(remaining("u:" + username, maxFailuresPerUser, now), remaining("i:" + ip, maxFailuresPerIp, now));
        return wait <= 0 ? 0 : Math.max(1, (wait + 999) / 1000);
    }

    public void recordFailure(String username, String ip) {
        long now = clock.getAsLong();
        if (failures.size() >= MAX_TRACKED_KEYS) {
            failures.values().removeIf(times -> isExpired(times, now));
            if (failures.size() >= MAX_TRACKED_KEYS) {
                failures.clear();
            }
        }
        add("u:" + username, now);
        add("i:" + ip, now);
    }

    public void recordSuccess(String username) {
        failures.remove("u:" + username);
    }

    private void add(String key, long now) {
        Deque<Long> times = failures.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (times) {
            prune(times, now);
            times.addLast(now);
        }
    }

    // 上限に達していれば、一番古い失敗が窓から外れるまでの残りミリ秒。達していなければ 0
    private long remaining(String key, int max, long now) {
        Deque<Long> times = failures.get(key);
        if (times == null) {
            return 0;
        }
        synchronized (times) {
            prune(times, now);
            return times.size() >= max ? times.peekFirst() + windowMillis - now : 0;
        }
    }

    private void prune(Deque<Long> times, long now) {
        while (!times.isEmpty() && times.peekFirst() + windowMillis <= now) {
            times.removeFirst();
        }
    }

    private boolean isExpired(Deque<Long> times, long now) {
        synchronized (times) {
            prune(times, now);
            return times.isEmpty();
        }
    }
}
