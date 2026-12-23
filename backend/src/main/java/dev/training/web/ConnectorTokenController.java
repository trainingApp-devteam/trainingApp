package dev.training.web;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.support.ServletUriComponentsBuilder;

// Claude（チャット）のカスタムコネクタに登録する、本人専用の秘密のURLを発行・確認・無効化する。
// URLの末尾の鍵はこの発行時に1回だけ返し、DBにはハッシュだけを残す
@RestController
@RequestMapping("/api/v1/auth/me/connector")
public class ConnectorTokenController {
    private static final SecureRandom RANDOM = new SecureRandom();

    private final JdbcTemplate jdbc;
    private final String publicBaseUrl;

    public ConnectorTokenController(JdbcTemplate jdbc, @Value("${trainingapp.public-base-url:}") String publicBaseUrl) {
        this.jdbc = jdbc;
        this.publicBaseUrl = publicBaseUrl.trim().replaceAll("/+$", "");
    }

    @GetMapping
    Map<String, Object> status(Authentication authentication) {
        long userId = userId(authentication.getName());
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("issued", false);
        result.put("createdAt", null);
        result.put("lastUsedAt", null);
        jdbc.query("SELECT created_at, last_used_at FROM connector_tokens WHERE user_id = ?", row -> {
            result.put("issued", true);
            result.put("createdAt", row.getTimestamp("created_at").toInstant().toString());
            Timestamp lastUsed = row.getTimestamp("last_used_at");
            result.put("lastUsedAt", lastUsed == null ? null : lastUsed.toInstant().toString());
        }, userId);
        return result;
    }

    // 発行（発行済みなら置き換え、前のURLは使えなくなる）
    @PostMapping
    @Transactional
    ResponseEntity<Map<String, Object>> issue(Authentication authentication) {
        long userId = userId(authentication.getName());
        String token = newToken();
        jdbc.update("DELETE FROM connector_tokens WHERE user_id = ?", userId);
        jdbc.update("INSERT INTO connector_tokens (user_id, token_hash) VALUES (?, ?)", userId, hash(token));
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("url", connectorUrl(token));
        result.put("createdAt", jdbc.queryForObject("SELECT created_at FROM connector_tokens WHERE user_id = ?",
                Timestamp.class, userId).toInstant().toString());
        return ResponseEntity.status(HttpStatus.CREATED).body(result);
    }

    @DeleteMapping
    @Transactional
    ResponseEntity<Void> revoke(Authentication authentication) {
        jdbc.update("DELETE FROM connector_tokens WHERE user_id = ?", userId(authentication.getName()));
        return ResponseEntity.noContent().build();
    }

    static String hash(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
    }

    private static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    // APIの公開URL + /mcp/<鍵>。前段のプロキシ（Render）が付ける X-Forwarded-* を使って組み立てる。
    // 組み立てたURLが実際と違う構成では TRAININGAPP_PUBLIC_BASE_URL で上書きできる
    private String connectorUrl(String token) {
        String base = StringUtils.hasText(publicBaseUrl)
                ? publicBaseUrl
                : ServletUriComponentsBuilder.fromCurrentContextPath().build().toUriString();
        return base + "/mcp/" + token;
    }

    private long userId(String username) {
        return jdbc.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, username);
    }
}
