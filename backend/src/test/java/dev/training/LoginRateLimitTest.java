package dev.training;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.UUID;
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
import org.springframework.transaction.annotation.Transactional;

// ログインの失敗が続いたら受け付けない（429）。上限を3回にして検証する
@SpringBootTest(properties = {
        "trainingapp.login-rate-limit.max-failures-per-user=3",
        "trainingapp.login-rate-limit.max-failures-per-ip=1000",
})
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Transactional
class LoginRateLimitTest {
    private static final String PASSWORD = "test-password-123";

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

    @Test
    void stopsTheLoginAfterRepeatedFailuresEvenWithTheCorrectPassword() throws Exception {
        String username = "limit" + UUID.randomUUID().toString().replace("-", "");
        jdbc.update("INSERT INTO users (username, password_hash, role, status) VALUES (?, ?, 'USER', 'ACTIVE')",
                username, passwordEncoder.encode(PASSWORD));

        for (int i = 0; i < 3; i++) {
            login(username, "wrong-password-" + i).andExpect(status().isUnauthorized());
        }

        // 4回目は、正しいパスワードでも受け付けない。待つ時間を Retry-After で返す
        login(username, PASSWORD)
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(jsonPath("$.code").value("TOO_MANY_ATTEMPTS"));
        // ほかのユーザー名には影響しない（存在しない名前は、通常どおり認証失敗）
        login("someone-else" + UUID.randomUUID(), "wrong-password").andExpect(status().isUnauthorized());
    }

    @Test
    void aSuccessfulLoginResetsTheCountForThatUsername() throws Exception {
        String username = "reset" + UUID.randomUUID().toString().replace("-", "");
        jdbc.update("INSERT INTO users (username, password_hash, role, status) VALUES (?, ?, 'USER', 'ACTIVE')",
                username, passwordEncoder.encode(PASSWORD));

        for (int round = 0; round < 3; round++) {
            login(username, "wrong-1").andExpect(status().isUnauthorized());
            login(username, "wrong-2").andExpect(status().isUnauthorized());
            // 失敗が上限（3回）に達する前に成功すると数え直すので、何度繰り返しても止まらない
            login(username, PASSWORD).andExpect(status().isOk());
        }
    }

    private org.springframework.test.web.servlet.ResultActions login(String username, String password) throws Exception {
        return mockMvc.perform(post("/api/v1/auth/login")
                .with(csrf())
                .contentType("application/json")
                .content(objectMapper.writeValueAsString(Map.of("username", username, "password", password))));
    }
}
