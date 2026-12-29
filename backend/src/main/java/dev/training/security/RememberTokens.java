package dev.training.security;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

// ログインを保つための端末ごとの鍵。鍵はパスワードでのログイン時に1回だけ返し、DBにはハッシュだけを残す
@Component
public class RememberTokens {
    private static final SecureRandom RANDOM = new SecureRandom();

    private final JdbcTemplate jdbc;
    private final Duration lifetime;

    public RememberTokens(JdbcTemplate jdbc, @Value("${server.servlet.session.timeout:30d}") Duration lifetime) {
        this.jdbc = jdbc;
        this.lifetime = lifetime;
    }

    public record Issued(String token, String hash) {}

    // 新しい鍵を作る。期限が切れた鍵はここで消す
    public Issued issue(long userId) {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        String hash = hash(token);
        Instant now = Instant.now();
        jdbc.update("DELETE FROM remember_tokens WHERE expires_at <= ?", Timestamp.from(now));
        jdbc.update("INSERT INTO remember_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)",
                userId, hash, Timestamp.from(now.plus(lifetime)));
        return new Issued(token, hash);
    }

    // 期限内で、利用者が有効なときだけユーザー名を返す
    public Optional<String> username(String token) {
        return jdbc.queryForList(
                        "SELECT u.username FROM remember_tokens t JOIN users u ON u.id = t.user_id "
                                + "WHERE t.token_hash = ? AND t.expires_at > ? AND u.status = 'ACTIVE'",
                        String.class, hash(token), Timestamp.from(Instant.now()))
                .stream()
                .findFirst();
    }

    public void delete(String hash) {
        jdbc.update("DELETE FROM remember_tokens WHERE token_hash = ?", hash);
    }

    // パスワードを変えたときは、操作した端末（keepHash）以外の鍵を無効にする
    public void deleteOthers(long userId, String keepHash) {
        jdbc.update("DELETE FROM remember_tokens WHERE user_id = ? AND token_hash <> ?", userId, keepHash == null ? "" : keepHash);
    }

    public void deleteAll(long userId) {
        jdbc.update("DELETE FROM remember_tokens WHERE user_id = ?", userId);
    }

    public static String hash(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
    }
}
