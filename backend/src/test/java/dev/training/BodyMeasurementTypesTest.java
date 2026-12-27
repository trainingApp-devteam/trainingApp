package dev.training;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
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
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

// 測定項目マスタに加えたウエスト・腕まわり（V20）を、体重と同じ仕組みで登録・取得できる
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Transactional
class BodyMeasurementTypesTest {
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
    void addsTheWaistAndTheArmToTheMeasurementTypes() {
        assertEquals(2, jdbc.queryForObject(
                "SELECT COUNT(*) FROM measurement_types WHERE code IN ('waist_cm', 'arm_cm') AND enabled = TRUE", Integer.class));
        assertEquals("cm", jdbc.queryForObject("SELECT unit FROM measurement_types WHERE code = 'waist_cm'", String.class));
    }

    @Test
    void savesAndListsTheWaistAndTheArmOfTheOwnerOnly() throws Exception {
        MockHttpSession owner = login(createUser());
        MockHttpSession other = login(createUser());

        measure(owner, "waist_cm", 82.5).andExpect(status().isCreated()).andExpect(jsonPath("$.unit").value("cm"));
        measure(owner, "arm_cm", 34).andExpect(status().isCreated());

        mockMvc.perform(get("/api/v1/body-measurements").param("measurementTypeCode", "waist_cm").session(owner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(1))
                .andExpect(jsonPath("$.content[0].value").value(82.5));
        // 他の利用者には見えない
        mockMvc.perform(get("/api/v1/body-measurements").param("measurementTypeCode", "waist_cm").session(other))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(0));
    }

    @Test
    void rejectsValuesOutsideTheRangeOfTheType() throws Exception {
        MockHttpSession session = login(createUser());

        measure(session, "waist_cm", 20).andExpect(status().isBadRequest());
        measure(session, "waist_cm", 300).andExpect(status().isBadRequest());
        measure(session, "arm_cm", 5).andExpect(status().isBadRequest());
        measure(session, "arm_cm", 101).andExpect(status().isBadRequest());
        // 範囲の端は受け付ける
        measure(session, "waist_cm", 30).andExpect(status().isCreated());
        measure(session, "arm_cm", 100).andExpect(status().isCreated());
    }

    private org.springframework.test.web.servlet.ResultActions measure(MockHttpSession session, String code, double value) throws Exception {
        return mockMvc.perform(post("/api/v1/body-measurements")
                .session(session)
                .with(csrf())
                .contentType("application/json")
                .content(objectMapper.writeValueAsString(
                        Map.of("measurementTypeCode", code, "measuredAt", "2026-12-20T09:00:00Z", "value", value))));
    }

    private String createUser() {
        String username = "meas" + UUID.randomUUID().toString().replace("-", "");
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
