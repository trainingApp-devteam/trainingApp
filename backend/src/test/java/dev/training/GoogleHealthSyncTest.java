package dev.training;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import dev.training.health.GoogleHealthClient;
import dev.training.health.GoogleHealthDataClient;
import dev.training.health.HealthTokenCipher;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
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
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

// Google Health からの取り込み。Googleとは通信せず、認証とデータ取得の部分を差し替えて確かめる
@SpringBootTest(properties = {
        "trainingapp.health.token-key=AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=",
        "trainingapp.health.google.client-id=test-client-id",
        "trainingapp.health.google.client-secret=test-client-secret",
        "trainingapp.public-base-url=https://api.example.com",
})
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Import(GoogleHealthSyncTest.Fakes.class)
@Transactional
class GoogleHealthSyncTest {
    private static final String PASSWORD = "test-password-123";

    static class FakeAuth implements GoogleHealthClient {
        boolean refreshFails = false;

        @Override
        public TokenResponse exchangeCode(String code, String redirectUri) {
            return new TokenResponse("access", "refresh", "");
        }

        @Override
        public String refreshAccessToken(String refreshToken) {
            if (refreshFails) {
                throw new GoogleAuthException("invalid_grant", null);
            }
            return "access-for-" + refreshToken;
        }

        @Override
        public void revoke(String token) {
        }
    }

    static class FakeData implements GoogleHealthDataClient {
        List<WeightSample> weights = new ArrayList<>();
        Optional<BigDecimal> height = Optional.empty();
        List<DaySteps> steps = new ArrayList<>();
        RuntimeException failure;
        Instant weightFrom;
        LocalDate stepsFrom;
        String accessToken;

        @Override
        public List<WeightSample> listWeights(String accessToken, Instant from) {
            fail();
            this.accessToken = accessToken;
            this.weightFrom = from;
            return weights;
        }

        @Override
        public Optional<BigDecimal> latestHeightCm(String accessToken) {
            fail();
            return height;
        }

        @Override
        public List<DaySteps> dailySteps(String accessToken, LocalDate from, LocalDate toExclusive) {
            fail();
            this.stepsFrom = from;
            return steps;
        }

        private void fail() {
            if (failure != null) {
                throw failure;
            }
        }
    }

    @TestConfiguration
    static class Fakes {
        @Bean
        @Primary
        FakeAuth fakeAuth() {
            return new FakeAuth();
        }

        @Bean
        @Primary
        FakeData fakeData() {
            return new FakeData();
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
    private HealthTokenCipher cipher;

    @Autowired
    private FakeAuth auth;

    @Autowired
    private FakeData data;

    @BeforeEach
    void reset() {
        auth.refreshFails = false;
        data.weights = new ArrayList<>();
        data.height = Optional.empty();
        data.steps = new ArrayList<>();
        data.failure = null;
    }

    @Test
    void importsWeightHeightAndStepsAndMarksTheSyncTime() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        connect(userId);
        data.weights = List.of(
                new GoogleHealthDataClient.WeightSample(Instant.parse("2026-12-20T22:30:00Z"), new BigDecimal("70.400")),
                new GoogleHealthDataClient.WeightSample(Instant.parse("2026-12-22T22:10:00Z"), new BigDecimal("69.800")));
        data.height = Optional.of(new BigDecimal("171.5"));
        data.steps = List.of(
                new GoogleHealthDataClient.DaySteps(LocalDate.of(2026, 12, 25), 8123),
                new GoogleHealthDataClient.DaySteps(LocalDate.of(2026, 12, 26), 10456));

        sync(session)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.weightsImported").value(2))
                .andExpect(jsonPath("$.heightCm").value(171.5))
                .andExpect(jsonPath("$.heightApplied").value(true))
                .andExpect(jsonPath("$.stepDays").value(2));

        assertEquals(2, count("SELECT COUNT(*) FROM body_measurements WHERE user_id = ? AND source = 'GOOGLE'", userId));
        assertEquals(new BigDecimal("70.400"), jdbc.queryForObject(
                "SELECT measurement_value FROM body_measurements WHERE user_id = ? AND external_id = ?", BigDecimal.class,
                userId, "2026-12-20T22:30:00Z"));
        assertEquals(new BigDecimal("171.5"), jdbc.queryForObject("SELECT height_cm FROM users WHERE id = ?", BigDecimal.class, userId));
        assertEquals(10456, count("SELECT steps FROM daily_steps WHERE user_id = ? AND step_date = DATE '2026-12-26'", userId));
        // 取り込みには、リフレッシュトークンから得たアクセストークンを使う
        assertEquals("access-for-refresh-token", data.accessToken);
        assertTrue(jdbc.queryForObject("SELECT last_synced_at FROM health_connections WHERE user_id = ?", Timestamp.class, userId) != null);
        // 最初の取り込みは、体重を365日前から、歩数を90日前から取る
        assertTrue(data.weightFrom.isBefore(Instant.now().minusSeconds(364L * 86400)));
        assertTrue(data.stepsFrom.isBefore(LocalDate.now().minusDays(88)));
    }

    @Test
    void doesNotImportTheSameWeightTwiceAndUpdatesTheStepsOfTheSameDay() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        connect(userId);
        data.weights = List.of(new GoogleHealthDataClient.WeightSample(Instant.parse("2026-12-20T22:30:00Z"), new BigDecimal("70.400")));
        data.steps = List.of(new GoogleHealthDataClient.DaySteps(LocalDate.of(2026, 12, 26), 3000));
        sync(session).andExpect(jsonPath("$.weightsImported").value(1));

        // 2回目: 同じ体重と、増えた歩数、新しい体重
        data.weights = List.of(
                new GoogleHealthDataClient.WeightSample(Instant.parse("2026-12-20T22:30:00Z"), new BigDecimal("70.400")),
                new GoogleHealthDataClient.WeightSample(Instant.parse("2026-12-26T22:30:00Z"), new BigDecimal("70.000")));
        data.steps = List.of(new GoogleHealthDataClient.DaySteps(LocalDate.of(2026, 12, 26), 9000));
        sync(session)
                .andExpect(jsonPath("$.weightsImported").value(1))
                .andExpect(jsonPath("$.stepDays").value(1));

        assertEquals(2, count("SELECT COUNT(*) FROM body_measurements WHERE user_id = ? AND source = 'GOOGLE'", userId));
        assertEquals(1, count("SELECT COUNT(*) FROM daily_steps WHERE user_id = ?", userId));
        assertEquals(9000, count("SELECT steps FROM daily_steps WHERE user_id = ? AND step_date = DATE '2026-12-26'", userId));
        // 2回目は、前回の少し前からだけ取り直す（さかのぼりすぎない）
        assertTrue(data.stepsFrom.isAfter(LocalDate.now().minusDays(10)));
    }

    @Test
    void keepsTheManualMeasurementsAndTheRegisteredHeight() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        connect(userId);
        jdbc.update("UPDATE users SET height_cm = 180.0 WHERE id = ?", userId);
        long weightType = jdbc.queryForObject("SELECT id FROM measurement_types WHERE code = 'weight_kg'", Long.class);
        jdbc.update("INSERT INTO body_measurements (user_id, measurement_type_id, measured_at, measurement_value) VALUES (?, ?, ?, ?)",
                userId, weightType, Timestamp.from(Instant.parse("2026-12-20T22:30:00Z")), new BigDecimal("71.0"));
        data.weights = List.of(new GoogleHealthDataClient.WeightSample(Instant.parse("2026-12-21T22:30:00Z"), new BigDecimal("70.5")));
        data.height = Optional.of(new BigDecimal("171.5"));

        sync(session)
                .andExpect(jsonPath("$.weightsImported").value(1))
                .andExpect(jsonPath("$.heightApplied").value(false));

        // 手入力の測定はそのまま残り、登録済みの身長は上書きされない
        assertEquals(1, count("SELECT COUNT(*) FROM body_measurements WHERE user_id = ? AND source IS NULL", userId));
        assertEquals(new BigDecimal("180.0"), jdbc.queryForObject("SELECT height_cm FROM users WHERE id = ?", BigDecimal.class, userId));
    }

    @Test
    void skipsWeightsOutsideTheRangeOfTheMeasurementType() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        connect(userId);
        data.weights = List.of(
                new GoogleHealthDataClient.WeightSample(Instant.parse("2026-12-20T22:30:00Z"), new BigDecimal("0.500")),
                new GoogleHealthDataClient.WeightSample(Instant.parse("2026-12-21T22:30:00Z"), new BigDecimal("70.000")));

        sync(session).andExpect(jsonPath("$.weightsImported").value(1));
    }

    @Test
    void requiresAConnection() throws Exception {
        MockHttpSession session = login(createUser());

        sync(session).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("HEALTH_NOT_CONNECTED"));
    }

    @Test
    void asksToReconnectAndRemovesTheConnectionWhenTheTokenIsNoLongerValid() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        connect(userId);
        auth.refreshFails = true;

        sync(session).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("HEALTH_RECONNECT_REQUIRED"));

        assertEquals(0, count("SELECT COUNT(*) FROM health_connections WHERE user_id = ?", userId));
    }

    @Test
    void explainsWhenTheGoogleAccountIsNotRegisteredToGoogleHealth() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        connect(userId);
        data.failure = new GoogleHealthDataClient.NotLinkedException();

        sync(session)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("HEALTH_ACCOUNT_NOT_LINKED"))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("fitbit.google.com/auth/signup")));
        // 登録の問題なので、連携は残す
        assertEquals(1, count("SELECT COUNT(*) FROM health_connections WHERE user_id = ?", userId));
        assertNull(jdbc.queryForObject("SELECT last_synced_at FROM health_connections WHERE user_id = ?", Timestamp.class, userId));
    }

    @Test
    void reportsAnUpstreamFailureWithoutChangingAnything() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        connect(userId);
        data.weights = List.of(new GoogleHealthDataClient.WeightSample(Instant.parse("2026-12-20T22:30:00Z"), new BigDecimal("70.400")));
        data.failure = new GoogleHealthDataClient.UpstreamException("boom", null);

        sync(session).andExpect(status().isBadGateway()).andExpect(jsonPath("$.code").value("HEALTH_UPSTREAM_ERROR"));

        assertEquals(0, count("SELECT COUNT(*) FROM body_measurements WHERE user_id = ? AND source = 'GOOGLE'", userId));
    }

    @Test
    void requiresLoginAndOnlyTouchesTheOwnData() throws Exception {
        mockMvc.perform(post("/api/v1/health/google/sync").with(csrf())).andExpect(status().isUnauthorized());

        String ownerName = createUser();
        long owner = userId(ownerName);
        String otherName = createUser();
        long other = userId(otherName);
        connect(owner);
        connect(other);
        data.steps = List.of(new GoogleHealthDataClient.DaySteps(LocalDate.of(2026, 12, 26), 5000));

        sync(login(ownerName)).andExpect(status().isOk());

        assertEquals(1, count("SELECT COUNT(*) FROM daily_steps WHERE user_id = ?", owner));
        assertEquals(0, count("SELECT COUNT(*) FROM daily_steps WHERE user_id = ?", other));
    }

    @Test
    void deletingTheAccountRemovesTheImportedSteps() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        connect(userId);
        data.steps = List.of(new GoogleHealthDataClient.DaySteps(LocalDate.of(2026, 12, 26), 5000));
        sync(session).andExpect(status().isOk());

        mockMvc.perform(delete("/api/v1/auth/me").session(session).with(csrf())
                        .contentType("application/json").content(objectMapper.writeValueAsString(Map.of("password", PASSWORD))))
                .andExpect(status().isNoContent());

        assertEquals(0, count("SELECT COUNT(*) FROM daily_steps WHERE user_id = ?", userId));
    }

    @Test
    void statusShowsTheLastSyncAfterAnImport() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        connect(userId);
        sync(session).andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/health/google").session(session))
                .andExpect(jsonPath("$.connected").value(true))
                .andExpect(jsonPath("$.lastSyncedAt").isNotEmpty());
    }

    private ResultActions sync(MockHttpSession session) throws Exception {
        return mockMvc.perform(post("/api/v1/health/google/sync").session(session).with(csrf()));
    }

    private void connect(long userId) {
        jdbc.update("INSERT INTO health_connections (user_id, provider, refresh_token_encrypted, scopes) VALUES (?, 'GOOGLE', ?, 'scopes')",
                userId, cipher.encrypt("refresh-token"));
    }

    private long userId(String username) {
        return jdbc.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, username);
    }

    private int count(String sql, long userId) {
        Integer value = jdbc.queryForObject(sql, Integer.class, userId);
        return value == null ? 0 : value;
    }

    private String createUser() {
        String username = "sync" + UUID.randomUUID().toString().replace("-", "");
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
