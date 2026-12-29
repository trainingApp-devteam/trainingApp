package dev.training.web;

import dev.training.health.HealthConnectionService;
import dev.training.security.LoginRateLimiter;
import dev.training.security.RememberTokens;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import java.math.BigDecimal;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.jdbc.core.JdbcTemplate;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {
    private static final Logger log = LoggerFactory.getLogger(AuthController.class);
    // このセッションにログインした端末の鍵のハッシュ。ログアウトやパスワード変更で使う
    private static final String REMEMBER_HASH = "rememberTokenHash";

    private final AuthenticationManager authenticationManager;
    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final LoginRateLimiter loginRateLimiter;
    private final HealthConnectionService healthConnections;

    private final RememberTokens rememberTokens;
    private final UserDetailsService userDetailsService;

    public AuthController(AuthenticationManager authenticationManager, JdbcTemplate jdbc, PasswordEncoder passwordEncoder,
            LoginRateLimiter loginRateLimiter, HealthConnectionService healthConnections, RememberTokens rememberTokens,
            UserDetailsService userDetailsService) {
        this.authenticationManager = authenticationManager;
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.loginRateLimiter = loginRateLimiter;
        this.healthConnections = healthConnections;
        this.rememberTokens = rememberTokens;
        this.userDetailsService = userDetailsService;
    }

    @GetMapping("/csrf")
    ResponseEntity<Void> csrf(CsrfToken token) {
        // 同一ドメインの画面はクッキー、別ドメインの画面はこのヘッダーの値を X-XSRF-TOKEN に付けて送る
        return ResponseEntity.noContent().header(token.getHeaderName(), token.getToken()).build();
    }

    @PostMapping("/login")
    Map<String, Object> login(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        Object username = body.get("username");
        Object password = body.get("password");
        if (!(username instanceof String user) || user.isBlank()
                || !(password instanceof String pass) || pass.isBlank()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "ユーザー名とパスワードを入力してください。", "username");
        }

        String normalizedUser = user.trim().toLowerCase(Locale.ROOT);
        String clientIp = request.getRemoteAddr();
        // 失敗が続いているユーザー名・接続元は、パスワードを確かめる前に止める（正しいパスワードでも、時間が過ぎるまで受け付けない）
        long retryAfter = loginRateLimiter.retryAfterSeconds(normalizedUser, clientIp);
        if (retryAfter > 0) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_ATTEMPTS",
                    "ログインに失敗した回数が多すぎます。しばらく待ってから、もう一度お試しください。", null, retryAfter);
        }

        try {
            Authentication authentication = authenticationManager.authenticate(
                    UsernamePasswordAuthenticationToken.unauthenticated(normalizedUser, pass));
            loginRateLimiter.recordSuccess(normalizedUser);
            HttpSession session = startSession(authentication, request);
            Map<String, Object> account = currentAccount(authentication.getName());
            RememberTokens.Issued issued = rememberTokens.issue((long) account.get("id"));
            session.setAttribute(REMEMBER_HASH, issued.hash());
            account.put("rememberToken", issued.token());
            return account;
        } catch (AuthenticationException exception) {
            loginRateLimiter.recordFailure(normalizedUser, clientIp);
            throw new ApiException(HttpStatus.UNAUTHORIZED, "AUTHENTICATION_FAILED", "ユーザー名またはパスワードが正しくありません。", null);
        }
    }

    // セッションのCookieが失われたときに、端末の鍵でログインし直す
    @PostMapping("/resume")
    Map<String, Object> resume(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        String token = body.get("token") instanceof String value ? value : "";
        String username = rememberTokens.username(token).orElseThrow(() -> new ApiException(
                HttpStatus.UNAUTHORIZED, "REMEMBER_TOKEN_INVALID", "もう一度ログインしてください。", null));
        // 原因を調べるための記録。Cookieの値や利用者は書かない
        boolean cookieSent = request.getCookies() != null
                && Arrays.stream(request.getCookies()).map(Cookie::getName).anyMatch("SESSION"::equals);
        log.info("端末の鍵でログインし直しました（セッションのCookie: {}）", cookieSent ? "届いたがサーバーにセッションが無い" : "届いていない");
        UserDetails user = userDetailsService.loadUserByUsername(username);
        HttpSession session = startSession(
                UsernamePasswordAuthenticationToken.authenticated(user, null, user.getAuthorities()), request);
        session.setAttribute(REMEMBER_HASH, RememberTokens.hash(token));
        return currentAccount(username);
    }

    private HttpSession startSession(Authentication authentication, HttpServletRequest request) {
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(authentication);
        SecurityContextHolder.setContext(context);
        if (request.getSession(false) != null) {
            request.changeSessionId();
        }
        HttpSession session = request.getSession(true);
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, context);
        return session;
    }

    @PostMapping("/logout")
    ResponseEntity<Void> logout(HttpServletRequest request) {
        SecurityContextHolder.clearContext();
        HttpSession session = request.getSession(false);
        if (session != null) {
            if (session.getAttribute(REMEMBER_HASH) instanceof String hash) {
                rememberTokens.delete(hash);
            }
            session.invalidate();
        }
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/refresh")
    Map<String, Object> refresh(HttpServletRequest request, Authentication authentication) {
        request.changeSessionId();
        return currentAccount(authentication.getName());
    }

    @GetMapping("/me")
    Map<String, Object> me(Authentication authentication) {
        return currentAccount(authentication.getName());
    }

    // 指定した項目だけを変更する。身長は一度登録したら変わらない前提だが、入力誤りの訂正は許可する
    @PatchMapping("/me")
    @Transactional
    Map<String, Object> updateMe(@RequestBody Map<String, Object> body, Authentication authentication) {
        String username = authentication.getName();
        if (body.containsKey("displayName")) {
            String displayName = ApiValues.text(body, "displayName", true, 100);
            jdbc.update("UPDATE users SET display_name = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE username = ?",
                    displayName, username);
        }
        if (body.containsKey("heightCm")) {
            if (body.get("heightCm") == null) {
                throw ApiValues.invalid("heightCm");
            }
            BigDecimal heightCm = ApiValues.decimal(body.get("heightCm"), "heightCm", new BigDecimal("50"), new BigDecimal("300"));
            if (heightCm.scale() > 1) {
                throw ApiValues.invalid("heightCm");
            }
            jdbc.update("UPDATE users SET height_cm = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE username = ?",
                    heightCm, username);
        }
        // 目標体重は null で解除する。範囲外と小数第2位以下は受け付けない
        if (body.containsKey("targetWeightKg")) {
            BigDecimal targetWeightKg = body.get("targetWeightKg") == null
                    ? null
                    : ApiValues.decimal(body.get("targetWeightKg"), "targetWeightKg", new BigDecimal("20"), new BigDecimal("300"));
            if (targetWeightKg != null && targetWeightKg.scale() > 1) {
                throw ApiValues.invalid("targetWeightKg");
            }
            jdbc.update("UPDATE users SET target_weight_kg = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE username = ?",
                    targetWeightKg, username);
        }
        return currentAccount(username);
    }

    @PutMapping("/me/password")
    @Transactional
    ResponseEntity<Void> changePassword(
            @RequestBody Map<String, Object> body, Authentication authentication, HttpServletRequest request) {
        Object currentInput = body.get("currentPassword");
        Object newInput = body.get("newPassword");
        if (!(currentInput instanceof String currentPassword) || currentPassword.isEmpty()) {
            throw ApiValues.invalid("currentPassword");
        }
        if (!(newInput instanceof String newPassword) || newPassword.length() < 12 || newPassword.length() > 128) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "新しいパスワードは12〜128文字で入力してください。", "newPassword");
        }
        Map<String, Object> user = jdbc.query("SELECT id, password_hash FROM users WHERE username = ?", row -> {
            if (!row.next()) {
                throw ApiValues.notFound();
            }
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("id", row.getLong("id"));
            result.put("hash", row.getString("password_hash"));
            return result;
        }, authentication.getName());
        if (!passwordEncoder.matches(currentPassword, (String) user.get("hash"))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "PASSWORD_MISMATCH", "現在のパスワードが正しくありません。", "currentPassword");
        }
        if (currentPassword.equals(newPassword)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "現在と異なるパスワードを入力してください。", "newPassword");
        }
        long userId = (long) user.get("id");
        jdbc.update("UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?",
                passwordEncoder.encode(newPassword), userId);
        jdbc.update("INSERT INTO audit_events (actor_user_id, action, target_type, target_id) VALUES (?, 'PASSWORD_CHANGED', 'USER', ?)",
                userId, userId);
        HttpSession session = request.getSession(false);
        rememberTokens.deleteOthers(userId,
                session != null && session.getAttribute(REMEMBER_HASH) instanceof String hash ? hash : null);
        request.changeSessionId();
        return ResponseEntity.noContent().build();
    }

    // 現在のパスワードで本人確認し、本人の全データを削除してセッションを無効化する。管理者は自分を削除できない
    @DeleteMapping("/me")
    @Transactional
    ResponseEntity<Void> deleteMe(@RequestBody Map<String, Object> body, Authentication authentication, HttpServletRequest request) {
        if (!(body.get("password") instanceof String password) || password.isEmpty()) {
            throw ApiValues.invalid("password");
        }
        Map<String, Object> user = jdbc.query("SELECT id, password_hash, role FROM users WHERE username = ?", row -> {
            if (!row.next()) {
                throw ApiValues.notFound();
            }
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("id", row.getLong("id"));
            result.put("hash", row.getString("password_hash"));
            result.put("role", row.getString("role"));
            return result;
        }, authentication.getName());
        if (!passwordEncoder.matches(password, (String) user.get("hash"))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "PASSWORD_MISMATCH", "現在のパスワードが正しくありません。", "password");
        }
        if ("ADMIN".equals(user.get("role"))) {
            throw new ApiException(HttpStatus.CONFLICT, "ADMIN_ACCOUNT", "管理者アカウントは削除できません。", null);
        }
        // 外部サービスとの連携は、Googleでトークンを失効させてから、保存分を消す（失効に失敗しても続ける）
        healthConnections.disconnect((long) user.get("id"));
        deleteAccountData((long) user.get("id"));
        SecurityContextHolder.clearContext();
        HttpSession session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
        return ResponseEntity.noContent().build();
    }

    // 利用者の全データを外部キーの依存順に削除する（呼び出し元のトランザクションで実行し、途中で失敗したら全体を取り消す）
    private void deleteAccountData(long userId) {
        jdbc.update("DELETE FROM set_records WHERE session_exercise_id IN "
                + "(SELECT se.id FROM session_exercises se JOIN training_sessions s ON s.id = se.session_id WHERE s.user_id = ?)", userId);
        jdbc.update("DELETE FROM session_exercises WHERE session_id IN (SELECT id FROM training_sessions WHERE user_id = ?)", userId);
        jdbc.update("DELETE FROM training_sessions WHERE user_id = ?", userId);
        jdbc.update("DELETE FROM routine_exercises WHERE routine_id IN (SELECT id FROM routines WHERE user_id = ?)", userId);
        jdbc.update("DELETE FROM routines WHERE user_id = ?", userId);
        jdbc.update("DELETE FROM body_measurements WHERE user_id = ?", userId);
        jdbc.update("DELETE FROM daily_steps WHERE user_id = ?", userId);
        jdbc.update("DELETE FROM health_oauth_states WHERE user_id = ?", userId);
        // 記録のセットは上で削除済みのため、この利用者の推定は参照されていない
        jdbc.update("DELETE FROM exercise_calorie_estimates WHERE user_id = ?", userId);
        // 招待は管理者が作成した記録として残し、利用者との紐づけだけを外す
        jdbc.update("UPDATE invitations SET requested_user_id = NULL WHERE requested_user_id = ?", userId);
        // Claudeコネクタの鍵（秘密のURL）
        jdbc.update("DELETE FROM connector_tokens WHERE user_id = ?", userId);
        rememberTokens.deleteAll(userId);
        // 監査ログのうち本人が操作したものだけ削除する（管理者が本人に対して行った操作の記録は残す）
        jdbc.update("DELETE FROM audit_events WHERE actor_user_id = ?", userId);
        jdbc.update("DELETE FROM users WHERE id = ?", userId);
    }

    private Map<String, Object> currentAccount(String username) {
        return jdbc.query(
                "SELECT id, username, display_name, role, height_cm, target_weight_kg FROM users WHERE username = ? AND status = 'ACTIVE'",
                row -> {
                    if (!row.next()) {
                        throw ApiValues.notFound();
                    }
                    Map<String, Object> account = new LinkedHashMap<>();
                    account.put("id", row.getLong("id"));
                    account.put("username", row.getString("username"));
                    account.put("displayName", row.getString("display_name"));
                    account.put("role", row.getString("role"));
                    account.put("heightCm", row.getBigDecimal("height_cm"));
                    account.put("targetWeightKg", row.getBigDecimal("target_weight_kg"));
                    return account;
                }, username);
    }
}