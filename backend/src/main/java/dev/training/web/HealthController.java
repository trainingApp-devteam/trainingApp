package dev.training.web;

import dev.training.health.HealthConnectionService;
import dev.training.health.HealthSyncService;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

// Google Health との連携（接続・解除）。連携の状態と、トークンは、本人のものだけを扱う
@RestController
@RequestMapping("/api/v1/health/google")
public class HealthController {
    private final HealthConnectionService service;
    private final HealthSyncService sync;
    private final JdbcTemplate jdbc;

    public HealthController(HealthConnectionService service, HealthSyncService sync, JdbcTemplate jdbc) {
        this.service = service;
        this.sync = sync;
        this.jdbc = jdbc;
    }

    @GetMapping
    Map<String, Object> status(Authentication authentication) {
        return service.status(userId(authentication.getName()));
    }

    // 同意画面のURLを返す。画面は、そのURLへ移動する
    @PostMapping("/authorize")
    Map<String, Object> authorize(Authentication authentication, HttpServletRequest request) {
        userId(authentication.getName());
        requireConfigured();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("authorizationUrl", service.authorizationUrl(request.getSession(true)));
        return result;
    }

    // Googleの同意画面から戻る先（ブラウザーの移動）。結果は、アカウント画面のクエリで知らせる
    @GetMapping("/callback")
    ResponseEntity<Void> callback(
            @RequestParam(required = false) String code,
            @RequestParam(required = false) String state,
            @RequestParam(required = false) String error,
            Authentication authentication,
            HttpServletRequest request) {
        long userId = userId(authentication.getName());
        String result = service.isConfigured()
                ? service.handleCallback(request.getSession(true), userId, code, state, error)
                : "error";
        return ResponseEntity.status(HttpStatus.FOUND)
                .header(HttpHeaders.LOCATION, URI.create(service.accountPageUrl(result)).toString())
                .build();
    }

    // 体重・身長・歩数を取り込む（手動、または連携の直後・画面を開いたときに画面が呼ぶ）。取り込んだ件数を返す
    @PostMapping("/sync")
    Map<String, Object> syncNow(Authentication authentication) {
        requireConfigured();
        return sync.sync(userId(authentication.getName()));
    }

    @DeleteMapping
    ResponseEntity<Void> disconnect(Authentication authentication) {
        service.disconnect(userId(authentication.getName()));
        return ResponseEntity.noContent().build();
    }

    private void requireConfigured() {
        if (!service.isConfigured()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "HEALTH_NOT_CONFIGURED",
                    "Google Healthとの連携は、まだ設定されていません。", null);
        }
    }

    private long userId(String username) {
        return jdbc.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, username);
    }
}
