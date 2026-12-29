package dev.training;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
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

// 期間のまとめ（GET /api/v1/statistics/summary）。本人の記録だけを、期間で集計する
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Transactional
class PeriodSummaryTest {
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
    void summarizesTheRecordsOfThePeriodWithoutTheWarmupSets() throws Exception {
        MockHttpSession session = login(createUser());
        long bench = exerciseId("bench_press");
        // 12/21: 本セット 60kg×10 と 70kg×5（= 950kg）、ウォームアップ 20kg×10 は、セット数にもトレーニング量にも含めない
        record(session, "2026-12-21", bench, List.of(
                set(1, 10, 60, "NORMAL"), set(2, 5, 70, "NORMAL"), set(3, 10, 20, "WARMUP")));
        // 同じ日にもう1回。記録は2つ、トレーニング日は1日
        record(session, "2026-12-21", bench, List.of(set(1, 8, 50, "NORMAL")));
        // 期間外
        record(session, "2026-12-20", bench, List.of(set(1, 10, 100, "NORMAL")));
        record(session, "2026-12-28", bench, List.of(set(1, 10, 100, "NORMAL")));

        summary(session, "2026-12-21", "2026-12-27")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sessionCount").value(2))
                .andExpect(jsonPath("$.trainingDays").value(1))
                .andExpect(jsonPath("$.setCount").value(3))
                .andExpect(jsonPath("$.volumeKg").value(1350.0))
                .andExpect(jsonPath("$.from").value("2026-12-21"))
                .andExpect(jsonPath("$.to").value("2026-12-27"));
    }

    @Test
    void summarizesAllTheRecordsWhenFromIsOmitted() throws Exception {
        MockHttpSession session = login(createUser());
        long bench = exerciseId("bench_press");
        record(session, "2024-03-05", bench, List.of(set(1, 10, 100, "NORMAL")));
        record(session, "2026-12-22", bench, List.of(set(1, 10, 100, "NORMAL")));
        // to より後は含めない
        record(session, "2026-12-30", bench, List.of(set(1, 10, 100, "NORMAL")));

        mockMvc.perform(get("/api/v1/statistics/summary").param("to", "2026-12-29").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sessionCount").value(2))
                .andExpect(jsonPath("$.volumeKg").value(2000.0))
                .andExpect(jsonPath("$.from").value("2024-03-05"))
                .andExpect(jsonPath("$.to").value("2026-12-29"));
    }

    @Test
    void returnsNoStartDateForAllTimeWithoutRecords() throws Exception {
        MockHttpSession session = login(createUser());

        mockMvc.perform(get("/api/v1/statistics/summary").param("to", "2026-12-29").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sessionCount").value(0))
                .andExpect(jsonPath("$.from").doesNotExist());
    }

    @Test
    void returnsZerosAndNoCaloriesForAPeriodWithoutRecords() throws Exception {
        MockHttpSession session = login(createUser());

        summary(session, "2026-01-05", "2026-01-11")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sessionCount").value(0))
                .andExpect(jsonPath("$.trainingDays").value(0))
                .andExpect(jsonPath("$.setCount").value(0))
                .andExpect(jsonPath("$.volumeKg").value(0.0))
                .andExpect(jsonPath("$.estimatedCaloriesKcal").doesNotExist())
                .andExpect(jsonPath("$.hasUnestimatedSets").value(false));
    }

    @Test
    void neverIncludesTheRecordsOfOtherUsers() throws Exception {
        MockHttpSession owner = login(createUser());
        MockHttpSession other = login(createUser());
        long bench = exerciseId("bench_press");
        record(other, "2026-12-22", bench, List.of(set(1, 10, 100, "NORMAL")));

        summary(owner, "2026-12-21", "2026-12-27")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sessionCount").value(0))
                .andExpect(jsonPath("$.setCount").value(0));
    }

    @Test
    void requiresLoginAndValidatesThePeriod() throws Exception {
        mockMvc.perform(get("/api/v1/statistics/summary").param("from", "2026-12-21").param("to", "2026-12-27"))
                .andExpect(status().isUnauthorized());

        MockHttpSession session = login(createUser());
        summary(session, "2026-12-27", "2026-12-21").andExpect(status().isBadRequest());
        summary(session, "2025-01-01", "2026-12-31").andExpect(status().isBadRequest());
        summary(session, "bad", "2026-12-31").andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/v1/statistics/summary").param("from", "2026-12-21").session(session))
                .andExpect(status().isBadRequest());
    }

    private ResultActions summary(MockHttpSession session, String from, String to) throws Exception {
        return mockMvc.perform(get("/api/v1/statistics/summary").param("from", from).param("to", to).session(session));
    }

    private static Map<String, Object> set(int number, int reps, double weight, String type) {
        return Map.of("setNumber", number, "reps", reps, "weightKg", weight, "setType", type);
    }

    private void record(MockHttpSession session, String date, long exerciseId, List<Map<String, Object>> sets) throws Exception {
        mockMvc.perform(post("/api/v1/training-sessions")
                        .session(session)
                        .with(csrf())
                        .contentType("application/json")
                        .content(objectMapper.writeValueAsString(Map.of(
                                "trainingDate", date,
                                "exercises", List.of(Map.of("exerciseId", exerciseId, "displayOrder", 1, "sets", sets))))))
                .andExpect(status().isCreated());
    }

    private long exerciseId(String code) {
        return jdbc.queryForObject("SELECT id FROM exercises WHERE exercise_code = ?", Long.class, code);
    }

    private String createUser() {
        String username = "sum" + UUID.randomUUID().toString().replace("-", "");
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
