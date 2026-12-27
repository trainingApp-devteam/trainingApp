package dev.training;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import dev.training.health.StepCalorieService;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

// 歩数の消費カロリーの目安（歩数の一覧・期間のまとめ・CSV）。kcal = MET × 3.5 × 体重kg ÷ 200 × 歩数 ÷ 1分あたりの歩数
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Transactional
class StepCalorieTest {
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
    void estimatesWithTheMetFormulaAndReturnsNullWithoutWeight() {
        StepCalorieService.Rate rate = new StepCalorieService.Rate(new BigDecimal("3.50"), 100);

        // 3.5 × 3.5 × 70 ÷ 200 = 4.2875 kcal/分 × (10000 ÷ 100 = 100分)
        assertEquals(new BigDecimal("428.75"), StepCalorieService.estimate(10000, new BigDecimal("70.0"), rate));
        assertEquals(new BigDecimal("0.00"), StepCalorieService.estimate(0, new BigDecimal("70.0"), rate));
        assertNull(StepCalorieService.estimate(10000, null, rate));
    }

    @Test
    void usesTheLatestWeightOnOrBeforeEachDay() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        weight(userId, "2026-12-20T03:00:00Z", "60.0");
        weight(userId, "2026-12-26T03:00:00Z", "70.0");
        steps(userId, "2026-12-19", 10000); // その日より前の測定が無いので、いちばん古い測定（60kg）
        steps(userId, "2026-12-22", 10000); // 60kg
        steps(userId, "2026-12-26", 10000); // 70kg（その日の測定を含む）

        list(session, "2026-12-19", "2026-12-27")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.days.length()").value(3))
                .andExpect(jsonPath("$.days[0].date").value("2026-12-19"))
                .andExpect(jsonPath("$.days[0].estimatedCaloriesKcal").value(367.5))
                .andExpect(jsonPath("$.days[1].estimatedCaloriesKcal").value(367.5))
                .andExpect(jsonPath("$.days[2].estimatedCaloriesKcal").value(428.75))
                .andExpect(jsonPath("$.totalSteps").value(30000))
                .andExpect(jsonPath("$.totalCaloriesKcal").value(1163.75))
                .andExpect(jsonPath("$.rate.metValue").value(3.5))
                .andExpect(jsonPath("$.rate.stepsPerMinute").value(100));
    }

    @Test
    void doesNotCalculateWithoutAnyWeight() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        steps(userId, "2026-12-26", 8000);

        list(session, "2026-12-26", "2026-12-26")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.days[0].steps").value(8000))
                .andExpect(jsonPath("$.days[0].estimatedCaloriesKcal").doesNotExist())
                .andExpect(jsonPath("$.totalSteps").value(8000))
                .andExpect(jsonPath("$.totalCaloriesKcal").doesNotExist());
    }

    @Test
    void neverIncludesTheStepsOfOtherUsers() throws Exception {
        String ownerName = createUser();
        MockHttpSession owner = login(ownerName);
        long otherId = userId(createUser());
        steps(otherId, "2026-12-26", 12345);

        list(owner, "2026-12-20", "2026-12-27")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.days.length()").value(0))
                .andExpect(jsonPath("$.totalSteps").value(0));
    }

    @Test
    void requiresLoginAndValidatesThePeriod() throws Exception {
        mockMvc.perform(get("/api/v1/statistics/steps").param("from", "2026-12-21").param("to", "2026-12-27"))
                .andExpect(status().isUnauthorized());

        MockHttpSession session = login(createUser());
        list(session, "2026-12-27", "2026-12-21").andExpect(status().isBadRequest());
        list(session, "2025-01-01", "2026-12-31").andExpect(status().isBadRequest());
        list(session, "bad", "2026-12-31").andExpect(status().isBadRequest());
    }

    @Test
    void addsStepsAndCaloriesToThePeriodSummary() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        weight(userId, "2026-12-20T03:00:00Z", "70.0");
        steps(userId, "2026-12-21", 10000);
        steps(userId, "2026-12-22", 5000);
        steps(userId, "2026-12-28", 99999); // 期間外

        mockMvc.perform(get("/api/v1/statistics/summary").param("from", "2026-12-21").param("to", "2026-12-27").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.stepCount").value(15000))
                .andExpect(jsonPath("$.stepDays").value(2))
                .andExpect(jsonPath("$.stepCaloriesKcal").value(643.13));

        // 歩数が無い期間は 0 日、kcal は計算しない
        mockMvc.perform(get("/api/v1/statistics/summary").param("from", "2026-01-05").param("to", "2026-01-11").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.stepCount").value(0))
                .andExpect(jsonPath("$.stepDays").value(0))
                .andExpect(jsonPath("$.stepCaloriesKcal").doesNotExist());
    }

    @Test
    void exportsTheStepsAsCsvForTheOwnerOnly() throws Exception {
        String username = createUser();
        long userId = userId(username);
        MockHttpSession session = login(username);
        weight(userId, "2026-12-20T03:00:00Z", "70.0");
        steps(userId, "2026-12-26", 10000);
        steps(userId, "2026-12-25", 4000);
        steps(userId(createUser()), "2026-12-24", 777);

        String csv = new String(mockMvc.perform(get("/api/v1/exports/daily-steps.csv").session(session))
                        .andExpect(status().isOk())
                        .andReturn().getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);

        assertTrue(csv.startsWith("\uFEFF日付,歩数,推定消費kcal"));
        assertTrue(csv.contains("2026-12-25,4000,171.50"));
        assertTrue(csv.contains("2026-12-26,10000,428.75"));
        assertTrue(csv.indexOf("2026-12-25") < csv.indexOf("2026-12-26"));
        assertTrue(!csv.contains("777"));
    }

    @Test
    void requiresLoginToExportTheSteps() throws Exception {
        mockMvc.perform(get("/api/v1/exports/daily-steps.csv")).andExpect(status().isUnauthorized());
    }

    private ResultActions list(MockHttpSession session, String from, String to) throws Exception {
        return mockMvc.perform(get("/api/v1/statistics/steps").param("from", from).param("to", to).session(session));
    }

    private void steps(long userId, String date, int steps) {
        jdbc.update("INSERT INTO daily_steps (user_id, step_date, steps, source) VALUES (?, DATE '" + date + "', ?, 'GOOGLE_HEALTH')",
                userId, steps);
    }

    private void weight(long userId, String measuredAt, String kg) {
        long weightType = jdbc.queryForObject("SELECT id FROM measurement_types WHERE code = 'weight_kg'", Long.class);
        jdbc.update("INSERT INTO body_measurements (user_id, measurement_type_id, measured_at, measurement_value) VALUES (?, ?, ?, ?)",
                userId, weightType, Timestamp.from(Instant.parse(measuredAt)), new BigDecimal(kg));
    }

    private long userId(String username) {
        return jdbc.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, username);
    }

    private String createUser() {
        String username = "stp" + UUID.randomUUID().toString().replace("-", "");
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
