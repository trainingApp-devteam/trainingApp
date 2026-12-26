package dev.training.health;

import jakarta.servlet.http.HttpSession;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

// Google Health との連携（接続・解除）。取り込むのは、体重・身長・歩数の読み取りだけ（スコープも、その2つに絞る）
@Service
public class HealthConnectionService {
    public static final String PROVIDER = "GOOGLE";
    // 体重・身長と、歩数の読み取り権限
    static final List<String> SCOPES = List.of(
            "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
            "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly");
    private static final String AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
    private static final String STATE_ATTRIBUTE = "googleHealthOAuthState";

    private final JdbcTemplate jdbc;
    private final HealthTokenCipher cipher;
    private final GoogleHealthClient google;
    private final String clientId;
    private final String clientSecret;
    private final String publicBaseUrl;
    private final String frontendUrl;
    private final SecureRandom random = new SecureRandom();

    public HealthConnectionService(
            JdbcTemplate jdbc,
            HealthTokenCipher cipher,
            GoogleHealthClient google,
            @Value("${trainingapp.health.google.client-id:}") String clientId,
            @Value("${trainingapp.health.google.client-secret:}") String clientSecret,
            @Value("${trainingapp.public-base-url:}") String publicBaseUrl,
            @Value("${trainingapp.health.frontend-url:}") String frontendUrl) {
        this.jdbc = jdbc;
        this.cipher = cipher;
        this.google = google;
        this.clientId = clientId;
        this.clientSecret = clientSecret;
        this.publicBaseUrl = stripTrailingSlash(publicBaseUrl);
        this.frontendUrl = frontendUrl == null ? "" : frontendUrl.endsWith("/") || frontendUrl.isEmpty() ? frontendUrl : frontendUrl + "/";
    }

    // クライアントID・シークレット・暗号化の鍵・公開URLがそろっているときだけ、連携を使える
    public boolean isConfigured() {
        return cipher.isConfigured() && !clientId.isBlank() && !clientSecret.isBlank() && !publicBaseUrl.isBlank();
    }

    public String redirectUri() {
        return publicBaseUrl + "/api/v1/health/google/callback";
    }

    // 連携が済んだあと・失敗したあとに、利用者を戻す画面（アカウント画面）。frontendUrl が未設定なら、相対パス
    public String accountPageUrl(String result) {
        return frontendUrl + "account?health=" + URLEncoder.encode(result, StandardCharsets.UTF_8);
    }

    public Map<String, Object> status(long userId) {
        Map<String, Object> result = new java.util.LinkedHashMap<>();
        result.put("configured", isConfigured());
        Optional<Map<String, Object>> connection = jdbc.query(
                "SELECT connected_at, last_synced_at FROM health_connections WHERE user_id = ? AND provider = ?",
                rows -> {
                    if (!rows.next()) {
                        return Optional.<Map<String, Object>>empty();
                    }
                    Map<String, Object> values = new java.util.LinkedHashMap<>();
                    values.put("connectedAt", rows.getTimestamp("connected_at").toInstant().toString());
                    Timestamp synced = rows.getTimestamp("last_synced_at");
                    values.put("lastSyncedAt", synced == null ? null : synced.toInstant().toString());
                    return Optional.of(values);
                }, userId, PROVIDER);
        result.put("connected", connection.isPresent());
        result.put("connectedAt", connection.map(values -> values.get("connectedAt")).orElse(null));
        result.put("lastSyncedAt", connection.map(values -> values.get("lastSyncedAt")).orElse(null));
        return result;
    }

    // Googleの同意画面のURLを作る。state（CSRF対策）はセッションに保存し、戻ってきたときに照合する。
    // access_type=offline と prompt=consent で、リフレッシュトークン（長く使える）を確実に受け取る
    public String authorizationUrl(HttpSession session) {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String state = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        session.setAttribute(STATE_ATTRIBUTE, state);
        return AUTH_URL
                + "?client_id=" + encode(clientId)
                + "&redirect_uri=" + encode(redirectUri())
                + "&response_type=code"
                + "&scope=" + encode(String.join(" ", SCOPES))
                + "&access_type=offline"
                + "&prompt=consent"
                + "&state=" + encode(state);
    }

    // 同意画面から戻ったときの処理。成功なら "connected"、拒否・不正・失敗なら理由を返す（"denied" / "invalid" / "error" / "partial"）
    public String handleCallback(HttpSession session, long userId, String code, String state, String error) {
        Object expected = session.getAttribute(STATE_ATTRIBUTE);
        session.removeAttribute(STATE_ATTRIBUTE);
        if (!(expected instanceof String expectedState) || state == null
                || !MessageDigest.isEqual(expectedState.getBytes(StandardCharsets.UTF_8), state.getBytes(StandardCharsets.UTF_8))) {
            return "invalid";
        }
        if (error != null || code == null || code.isBlank()) {
            return "denied";
        }
        GoogleHealthClient.TokenResponse tokens;
        try {
            tokens = google.exchangeCode(code, redirectUri());
        } catch (GoogleHealthClient.GoogleAuthException e) {
            return "error";
        }
        if (tokens.refreshToken() == null || tokens.refreshToken().isBlank()) {
            return "error";
        }
        // 利用者が、同意画面で一部の権限だけを許可することがある。2つとも許可されていないと、取り込めない
        String granted = tokens.scope() == null ? "" : tokens.scope();
        for (String scope : SCOPES) {
            if (!List.of(granted.split("\\s+")).contains(scope)) {
                google.revoke(tokens.refreshToken());
                return "partial";
            }
        }
        String encrypted = cipher.encrypt(tokens.refreshToken());
        int updated = jdbc.update(
                "UPDATE health_connections SET refresh_token_encrypted = ?, scopes = ?, connected_at = CURRENT_TIMESTAMP(6), last_synced_at = NULL "
                        + "WHERE user_id = ? AND provider = ?", encrypted, granted, userId, PROVIDER);
        if (updated == 0) {
            jdbc.update("INSERT INTO health_connections (user_id, provider, refresh_token_encrypted, scopes) VALUES (?, ?, ?, ?)",
                    userId, PROVIDER, encrypted, granted);
        }
        return "connected";
    }

    // 連携を解除する。Googleでトークンを失効させ（失敗しても続ける）、こちらの保存分を消す。連携が無くてもエラーにしない
    public void disconnect(long userId) {
        List<String> tokens = jdbc.query(
                "SELECT refresh_token_encrypted FROM health_connections WHERE user_id = ? AND provider = ?",
                (row, index) -> row.getString("refresh_token_encrypted"), userId, PROVIDER);
        for (String encrypted : tokens) {
            try {
                google.revoke(cipher.decrypt(encrypted));
            } catch (RuntimeException ignored) {
                // 鍵が変わって復号できない場合も、保存分は消す
            }
        }
        jdbc.update("DELETE FROM health_connections WHERE user_id = ? AND provider = ?", userId, PROVIDER);
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    private static String stripTrailingSlash(String value) {
        if (value == null) {
            return "";
        }
        return value.endsWith("/") ? value.substring(0, value.length() - 1) : value;
    }
}
