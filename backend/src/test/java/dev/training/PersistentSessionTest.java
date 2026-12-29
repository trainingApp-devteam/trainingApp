package dev.training;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

// ログイン状態をDB（Spring Session JDBC）へ保存し、Cookieだけで続けられること。本番と同じ構成（devプロファイルの除外を打ち消す）で検証する。
// 実際にコミットされることを見るため @Transactional は付けず、作った利用者とセッションは終了時に削除する
@SpringBootTest(properties = {
        "spring.autoconfigure.exclude=",
        "server.servlet.session.cookie.same-site=none",
        "server.servlet.session.cookie.secure=true",
})
@AutoConfigureMockMvc
@ActiveProfiles("dev")
class PersistentSessionTest {
    private static final String PASSWORD = "test-password-123";
    // 30日（秒）。application.yml の既定値
    private static final String THIRTY_DAYS = "Max-Age=2592000";

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        PostgresTestDatabase.register(registry);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private ObjectMapper objectMapper;

    private String username;

    @AfterEach
    void cleanUp() {
        if (username != null) {
            jdbc.update("DELETE FROM spring_session WHERE principal_name = ?", username);
            jdbc.update("DELETE FROM users WHERE username = ?", username);
        }
    }

    @Test
    void keepsTheLoginInTheDatabaseForThirtyDaysAndEndsItOnLogout() throws Exception {
        username = "keep" + UUID.randomUUID().toString().replace("-", "");
        jdbc.update("INSERT INTO users (username, password_hash, role, status) VALUES (?, ?, 'USER', 'ACTIVE')",
                username, passwordEncoder.encode(PASSWORD));

        MvcResult login = mockMvc.perform(post("/api/v1/auth/login")
                        .with(csrf())
                        .contentType("application/json")
                        .content(objectMapper.writeValueAsString(Map.of("username", username, "password", PASSWORD))))
                .andExpect(status().isOk())
                // ブラウザーを閉じても残るよう、Cookieに30日の有効期限が付く
                .andExpect(header().string("Set-Cookie", containsString(THIRTY_DAYS)))
                .andReturn();
        Cookie session = login.getResponse().getCookie("SESSION");
        assertNotNull(session);
        assertEquals(1, sessionRows());

        // サーバーのメモリ上のセッションを使わず、Cookieだけで本人と分かる（サーバーが停止・再起動した後と同じ状態）
        mockMvc.perform(get("/api/v1/auth/me").cookie(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value(username));

        mockMvc.perform(post("/api/v1/auth/logout").cookie(session).with(csrf()))
                .andExpect(status().is2xxSuccessful());
        assertEquals(0, sessionRows());
        mockMvc.perform(get("/api/v1/auth/me").cookie(session))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void logsInAgainWithTheDeviceKeyWhenTheSessionIsLost() throws Exception {
        username = "resume" + UUID.randomUUID().toString().replace("-", "");
        jdbc.update("INSERT INTO users (username, password_hash, role, status) VALUES (?, ?, 'USER', 'ACTIVE')",
                username, passwordEncoder.encode(PASSWORD));

        MvcResult login = mockMvc.perform(post("/api/v1/auth/login")
                        .with(csrf())
                        .contentType("application/json")
                        .content(objectMapper.writeValueAsString(Map.of("username", username, "password", PASSWORD))))
                .andExpect(status().isOk())
                .andReturn();
        String token = objectMapper.readTree(login.getResponse().getContentAsString()).get("rememberToken").asText();
        String body = objectMapper.writeValueAsString(Map.of("token", token));

        // セッションもCookieも失われた状態
        jdbc.update("DELETE FROM spring_session WHERE principal_name = ?", username);
        MvcResult resumed = mockMvc.perform(post("/api/v1/auth/resume").with(csrf()).contentType("application/json").content(body))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value(username))
                .andReturn();
        Cookie session = resumed.getResponse().getCookie("SESSION");
        assertNotNull(session);
        mockMvc.perform(get("/api/v1/auth/me").cookie(session))
                .andExpect(status().isOk());

        // ログアウトすると鍵も使えなくなる
        mockMvc.perform(post("/api/v1/auth/logout").cookie(session).with(csrf()))
                .andExpect(status().is2xxSuccessful());
        mockMvc.perform(post("/api/v1/auth/resume").with(csrf()).contentType("application/json").content(body))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void rejectsAnExpiredDeviceKey() throws Exception {
        username = "expired" + UUID.randomUUID().toString().replace("-", "");
        jdbc.update("INSERT INTO users (username, password_hash, role, status) VALUES (?, ?, 'USER', 'ACTIVE')",
                username, passwordEncoder.encode(PASSWORD));

        MvcResult login = mockMvc.perform(post("/api/v1/auth/login")
                        .with(csrf())
                        .contentType("application/json")
                        .content(objectMapper.writeValueAsString(Map.of("username", username, "password", PASSWORD))))
                .andExpect(status().isOk())
                .andReturn();
        String token = objectMapper.readTree(login.getResponse().getContentAsString()).get("rememberToken").asText();
        jdbc.update("UPDATE remember_tokens SET expires_at = TIMESTAMP '2000-01-01 00:00:00' "
                + "WHERE user_id = (SELECT id FROM users WHERE username = ?)", username);

        mockMvc.perform(post("/api/v1/auth/resume").with(csrf()).contentType("application/json")
                        .content(objectMapper.writeValueAsString(Map.of("token", token))))
                .andExpect(status().isUnauthorized());
    }

    private int sessionRows() {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM spring_session WHERE principal_name = ?", Integer.class, username);
        return count == null ? 0 : count;
    }
}
