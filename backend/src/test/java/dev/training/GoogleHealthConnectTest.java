package dev.training;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.startsWith;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import dev.training.health.GoogleHealthClient;
import dev.training.health.HealthTokenCipher;
import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

// Google Health との連携（接続・解除）。Googleとは通信せず、通信の部分を差し替えて確かめる
@SpringBootTest(properties = {
        "trainingapp.health.token-key=AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=",
        "trainingapp.health.google.client-id=test-client-id",
        "trainingapp.health.google.client-secret=test-client-secret",
        "trainingapp.public-base-url=https://api.example.com",
        "trainingapp.health.frontend-url=https://app.example.com/trainingApp",
})
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Import(GoogleHealthConnectTest.FakeGoogle.class)
@Transactional
class GoogleHealthConnectTest {
    private static final String PASSWORD = "test-password-123";
    private static final String BOTH_SCOPES =
            "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly "
                    + "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly";

    // Googleの代わり。受け取った認可コードと、失効したトークンを記録する
    static class FakeGoogleClient implements GoogleHealthClient {
        final List<String> revoked = new ArrayList<>();
        String grantedScope = BOTH_SCOPES;
        boolean failExchange = false;

        @Override
        public TokenResponse exchangeCode(String code, String redirectUri) {
            if (failExchange) {
                throw new GoogleAuthException("invalid_grant", null);
            }
            return new TokenResponse("access-" + code, "refresh-" + code, grantedScope);
        }

        @Override
        public String refreshAccessToken(String refreshToken) {
            return "access-refreshed";
        }

        @Override
        public void revoke(String token) {
            revoked.add(token);
        }
    }

    @TestConfiguration
    static class FakeGoogle {
        @Bean
        @Primary
        FakeGoogleClient fakeGoogleClient() {
            return new FakeGoogleClient();
        }
    }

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

    @Autowired
    private FakeGoogleClient google;

    @Autowired
    private HealthTokenCipher cipher;

    @BeforeEach
    void resetFake() {
        google.revoked.clear();
        google.grantedScope = BOTH_SCOPES;
        google.failExchange = false;
    }

    @Test
    void startsNotConnected() throws Exception {
        MockHttpSession session = login(createUser());

        mockMvc.perform(get("/api/v1/health/google").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.configured").value(true))
                .andExpect(jsonPath("$.connected").value(false));
    }

    @Test
    void requiresLogin() throws Exception {
        mockMvc.perform(get("/api/v1/health/google")).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/health/google/authorize").with(csrf())).andExpect(status().isUnauthorized());
        mockMvc.perform(delete("/api/v1/health/google").with(csrf())).andExpect(status().isUnauthorized());
    }

    @Test
    void authorizeReturnsTheConsentUrlWithTheMinimalScopesAndAState() throws Exception {
        MockHttpSession session = login(createUser());

        MvcResult result = mockMvc.perform(post("/api/v1/health/google/authorize").session(session).with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authorizationUrl", startsWith("https://accounts.google.com/o/oauth2/v2/auth?")))
                .andReturn();
        String url = objectMapper.readTree(result.getResponse().getContentAsString()).get("authorizationUrl").asText();
        assertTrue(url.contains("client_id=test-client-id"));
        assertTrue(url.contains("redirect_uri=https%3A%2F%2Fapi.example.com%2Fapi%2Fv1%2Fhealth%2Fgoogle%2Fcallback"));
        assertTrue(url.contains("access_type=offline"));
        assertTrue(url.contains("prompt=consent"));
        // 体重・身長と歩数の読み取りだけ。書き込みや、他のデータ（心拍・睡眠など）の権限は求めない
        assertTrue(url.contains("googlehealth.health_metrics_and_measurements.readonly"));
        assertTrue(url.contains("googlehealth.activity_and_fitness.readonly"));
        assertFalse(url.contains("writeonly"));
        assertFalse(url.contains("client_secret"));
        assertNotEquals("", stateOf(url));
    }

    @Test
    void callbackWithTheRightStateStoresTheTokenEncryptedAndRedirectsToTheAccountPage() throws Exception {
        String username = createUser();
        MockHttpSession session = login(username);
        String state = beginAuthorization(session);

        mockMvc.perform(get("/api/v1/health/google/callback").param("code", "abc").param("state", state))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", "https://app.example.com/trainingApp/account?health=connected"));

        mockMvc.perform(get("/api/v1/health/google").session(session))
                .andExpect(jsonPath("$.connected").value(true))
                .andExpect(jsonPath("$.lastSyncedAt").doesNotExist());
        String stored = jdbc.queryForObject(
                "SELECT refresh_token_encrypted FROM health_connections WHERE user_id = (SELECT id FROM users WHERE username = ?)",
                String.class, username);
        // 平文では保存されず、鍵で復号すると元のトークンになる
        assertFalse(stored.contains("refresh-abc"));
        assertEquals("refresh-abc", cipher.decrypt(stored));
    }

    @Test
    void callbackWithAWrongOrMissingStateDoesNotConnect() throws Exception {
        MockHttpSession session = login(createUser());
        beginAuthorization(session);

        mockMvc.perform(get("/api/v1/health/google/callback").param("code", "abc").param("state", "forged"))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", containsString("health=invalid")));
        // 認可を始めていない（stateがセッションに無い）利用者の戻りも受け付けない
        MockHttpSession another = login(createUser());
        mockMvc.perform(get("/api/v1/health/google/callback").param("code", "abc"))
                .andExpect(header().string("Location", containsString("health=invalid")));

        mockMvc.perform(get("/api/v1/health/google").session(session)).andExpect(jsonPath("$.connected").value(false));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM health_connections", Integer.class));
    }

    @Test
    void callbackNeedsNoLoginCookieAndIdentifiesTheUserOnlyByTheState() throws Exception {
        String username = createUser();
        String other = createUser();
        MockHttpSession session = login(username);
        login(other);
        String state = beginAuthorization(session);

        // ログインのCookie（セッション）を付けずに戻ってきても、連携を始めた利用者の連携になる
        mockMvc.perform(get("/api/v1/health/google/callback").param("code", "abc").param("state", state))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", containsString("health=connected")));

        assertEquals(1, jdbc.queryForObject(
                "SELECT COUNT(*) FROM health_connections WHERE user_id = (SELECT id FROM users WHERE username = ?)", Integer.class, username));
        assertEquals(0, jdbc.queryForObject(
                "SELECT COUNT(*) FROM health_connections WHERE user_id = (SELECT id FROM users WHERE username = ?)", Integer.class, other));
    }

    @Test
    void theStateWorksOnlyOnceAndIsStoredOnlyAsAHash() throws Exception {
        MockHttpSession session = login(createUser());
        String state = beginAuthorization(session);
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM health_oauth_states WHERE state_hash = ?", Integer.class, state));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM health_oauth_states", Integer.class));

        mockMvc.perform(get("/api/v1/health/google/callback").param("code", "abc").param("state", state))
                .andExpect(header().string("Location", containsString("health=connected")));
        // 同じstateを、もう一度使っても受け付けない
        mockMvc.perform(get("/api/v1/health/google/callback").param("code", "abc").param("state", state))
                .andExpect(header().string("Location", containsString("health=invalid")));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM health_oauth_states", Integer.class));
    }

    @Test
    void anExpiredStateIsRejectedAndRemoved() throws Exception {
        MockHttpSession session = login(createUser());
        String state = beginAuthorization(session);
        jdbc.update("UPDATE health_oauth_states SET expires_at = ?", java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(60)));

        mockMvc.perform(get("/api/v1/health/google/callback").param("code", "abc").param("state", state))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", containsString("health=invalid")));

        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM health_connections", Integer.class));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM health_oauth_states", Integer.class));
    }

    @Test
    void startingAgainRemovesTheExpiredStatesOfOthers() throws Exception {
        MockHttpSession first = login(createUser());
        beginAuthorization(first);
        jdbc.update("UPDATE health_oauth_states SET expires_at = ?", java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(60)));

        beginAuthorization(login(createUser()));

        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM health_oauth_states", Integer.class));
    }

    @Test
    void callbackWhenTheUserDeniedOrTheExchangeFailsDoesNotConnect() throws Exception {
        MockHttpSession denied = login(createUser());
        String deniedState = beginAuthorization(denied);
        mockMvc.perform(get("/api/v1/health/google/callback").param("error", "access_denied").param("state", deniedState))
                .andExpect(header().string("Location", containsString("health=denied")));

        MockHttpSession failed = login(createUser());
        String failedState = beginAuthorization(failed);
        google.failExchange = true;
        mockMvc.perform(get("/api/v1/health/google/callback").param("code", "bad").param("state", failedState))
                .andExpect(header().string("Location", containsString("health=error")));

        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM health_connections", Integer.class));
    }

    @Test
    void callbackWhenOnlySomeScopesWereGrantedRevokesAndDoesNotConnect() throws Exception {
        MockHttpSession session = login(createUser());
        String state = beginAuthorization(session);
        google.grantedScope = "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly";

        mockMvc.perform(get("/api/v1/health/google/callback").param("code", "abc").param("state", state))
                .andExpect(header().string("Location", containsString("health=partial")));

        assertEquals(List.of("refresh-abc"), google.revoked);
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM health_connections", Integer.class));
    }

    @Test
    void disconnectRevokesTheTokenAndDeletesItButOnlyForTheOwner() throws Exception {
        MockHttpSession owner = login(createUser());
        MockHttpSession other = login(createUser());
        connect(owner, "owner");
        connect(other, "other");

        mockMvc.perform(delete("/api/v1/health/google").session(owner).with(csrf())).andExpect(status().isNoContent());

        assertEquals(List.of("refresh-owner"), google.revoked);
        mockMvc.perform(get("/api/v1/health/google").session(owner)).andExpect(jsonPath("$.connected").value(false));
        mockMvc.perform(get("/api/v1/health/google").session(other)).andExpect(jsonPath("$.connected").value(true));
        // 連携が無い状態で解除しても、エラーにならない
        mockMvc.perform(delete("/api/v1/health/google").session(owner).with(csrf())).andExpect(status().isNoContent());
    }

    @Test
    void deletingTheAccountRevokesAndRemovesTheConnection() throws Exception {
        String username = createUser();
        MockHttpSession session = login(username);
        connect(session, "gone");

        mockMvc.perform(delete("/api/v1/auth/me").session(session).with(csrf())
                        .contentType("application/json").content(objectMapper.writeValueAsString(Map.of("password", PASSWORD))))
                .andExpect(status().isNoContent());

        assertEquals(List.of("refresh-gone"), google.revoked);
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM health_connections", Integer.class));
    }

    private void connect(MockHttpSession session, String code) throws Exception {
        String state = beginAuthorization(session);
        mockMvc.perform(get("/api/v1/health/google/callback").param("code", code).param("state", state))
                .andExpect(header().string("Location", containsString("health=connected")));
    }

    private String beginAuthorization(MockHttpSession session) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/health/google/authorize").session(session).with(csrf()))
                .andExpect(status().isOk()).andReturn();
        return stateOf(objectMapper.readTree(result.getResponse().getContentAsString()).get("authorizationUrl").asText());
    }

    private static String stateOf(String url) {
        for (String pair : URI.create(url).getRawQuery().split("&")) {
            if (pair.startsWith("state=")) {
                return pair.substring("state=".length());
            }
        }
        return "";
    }

    private String createUser() {
        String username = "hc" + UUID.randomUUID().toString().replace("-", "");
        jdbc.update("INSERT INTO users (username, password_hash, role, status) VALUES (?, ?, 'USER', 'ACTIVE')",
                username, passwordEncoder.encode(PASSWORD));
        return username;
    }

    private MockHttpSession login(String username) throws Exception {
        return (MockHttpSession) mockMvc.perform(post("/api/v1/auth/login")
                        .with(csrf())
                        .contentType("application/json")
                        .content(objectMapper.writeValueAsString(Map.of("username", username, "password", PASSWORD))))
                .andExpect(status().isOk())
                .andReturn().getRequest().getSession(false);
    }
}
