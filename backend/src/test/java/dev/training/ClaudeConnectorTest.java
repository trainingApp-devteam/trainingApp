package dev.training;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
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
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

// Claudeのカスタムコネクタ（秘密のURL + MCP）から記録を書き込む
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("dev")
@Transactional
class ClaudeConnectorTest {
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

    private String owner;
    private String other;

    @BeforeEach
    void createUsers() {
        String suffix = UUID.randomUUID().toString().replace("-", "");
        owner = "owner" + suffix;
        other = "other" + suffix;
        String hash = passwordEncoder.encode("test-password-123");
        jdbc.update("INSERT INTO users (username, password_hash, role, status) VALUES (?, ?, 'USER', 'ACTIVE')", owner, hash);
        jdbc.update("INSERT INTO users (username, password_hash, role, status) VALUES (?, ?, 'USER', 'ACTIVE')", other, hash);
    }

    @Test
    void issuesShowsAndRevokesTheSecretUrl() throws Exception {
        mockMvc.perform(post("/api/v1/auth/me/connector").with(csrf())).andExpect(status().isUnauthorized());
        MockHttpSession session = login(owner);
        mockMvc.perform(get("/api/v1/auth/me/connector").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.issued").value(false));

        String first = issue(session);
        assertTrue(first.startsWith("http://localhost/mcp/"), first);
        // 鍵そのものはDBに残さない
        String token = first.substring(first.lastIndexOf('/') + 1);
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM connector_tokens WHERE token_hash = ?", Integer.class, token));
        mockMvc.perform(get("/api/v1/auth/me/connector").session(session))
                .andExpect(jsonPath("$.issued").value(true))
                .andExpect(jsonPath("$.lastUsedAt").doesNotExist());

        assertEquals(200, mcp(first, rpc("ping", Map.of())).getResponse().getStatus());
        mockMvc.perform(get("/api/v1/auth/me/connector").session(session))
                .andExpect(jsonPath("$.lastUsedAt").isNotEmpty());

        // 再発行すると前のURLは使えない
        String second = issue(session);
        assertNotEquals(first, second);
        assertEquals(404, mcp(first, rpc("ping", Map.of())).getResponse().getStatus());
        assertEquals(200, mcp(second, rpc("ping", Map.of())).getResponse().getStatus());

        mockMvc.perform(delete("/api/v1/auth/me/connector").session(session).with(csrf())).andExpect(status().isNoContent());
        assertEquals(404, mcp(second, rpc("ping", Map.of())).getResponse().getStatus());
    }

    @Test
    void speaksMcpAndRejectsUnknownKeys() throws Exception {
        assertEquals(404, mcp("http://localhost/mcp/" + "x".repeat(43), rpc("ping", Map.of())).getResponse().getStatus());
        String url = issue(login(owner));

        JsonNode init = body(mcp(url, rpc("initialize", Map.of("protocolVersion", "2025-06-18",
                "capabilities", Map.of(), "clientInfo", Map.of("name", "test", "version", "1")))));
        assertEquals("2025-06-18", init.at("/result/protocolVersion").asText());
        assertTrue(init.at("/result/capabilities/tools").isObject());

        MvcResult notification = mcp(url, "{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}");
        assertEquals(202, notification.getResponse().getStatus());

        JsonNode tools = body(mcp(url, rpc("tools/list", Map.of())));
        List<String> names = tools.at("/result/tools").findValuesAsText("name");
        assertTrue(names.containsAll(List.of("record_workout", "record_body_measurements", "list_exercises", "list_recent_workouts")), names.toString());

        JsonNode exercises = body(mcp(url, call("list_exercises", Map.of())));
        assertTrue(exercises.at("/result/content/0/text").asText().contains("ベンチプレス"));

        assertEquals(-32601, body(mcp(url, rpc("resources/list", Map.of()))).at("/error/code").asInt());
        mockMvc.perform(get(path(url))).andExpect(status().isMethodNotAllowed());
    }

    @Test
    void recordsSetsFromChatIntoTheOwnersHistory() throws Exception {
        MockHttpSession session = login(owner);
        String url = issue(session);
        // 体重があれば消費カロリーも推定する
        long userId = jdbc.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, owner);
        jdbc.update("INSERT INTO body_measurements (user_id, measurement_type_id, measured_at, measurement_value) "
                + "SELECT ?, id, CURRENT_TIMESTAMP(6), 70 FROM measurement_types WHERE code = 'weight_kg'", userId);

        JsonNode result = body(mcp(url, call("record_workout", Map.of(
                "date", "2026-12-20",
                "exercises", List.of(
                        Map.of("exercise", "ベンチ", "sets", List.of(Map.of("weightKg", 60, "reps", 10, "count", 3))),
                        Map.of("exercise", "懸垂", "sets", List.of(Map.of("reps", 8), Map.of("reps", 6))))))));
        assertFalse(result.at("/result/isError").asBoolean(), result.toString());
        String text = result.at("/result/content/0/text").asText();
        assertTrue(text.contains("ベンチプレス: 60kg×10回 ×3セット"), text);
        assertTrue(text.contains("ディップス・チンニングマシン: 8回、6回"), text);
        assertTrue(text.contains("kcal"), text);

        JsonNode history = objectMapper.readTree(mockMvc.perform(get("/api/v1/training-sessions").session(session))
                .andReturn().getResponse().getContentAsString());
        assertEquals(1, history.at("/totalElements").asInt());
        JsonNode recorded = history.at("/content/0");
        assertEquals("2026-12-20", recorded.at("/trainingDate").asText());
        assertEquals(3, recorded.at("/exercises/0/sets").size());
        assertEquals(60, recorded.at("/exercises/0/sets/0/weightKg").asInt());
        assertTrue(recorded.at("/exercises/0/sets/0/estimatedCaloriesKcal").asDouble() > 0);

        // 同じ日の続きは同じ記録の末尾に足す。時間で記録する種目は分で受け取る
        JsonNode appended = body(mcp(url, call("record_workout", Map.of(
                "date", "2026-12-20",
                "exercises", List.of(Map.of("exercise", "トレッドミル", "sets", List.of(Map.of("minutes", 20))))))));
        assertTrue(appended.at("/result/content/0/text").asText().contains("追加しました"), appended.toString());
        JsonNode merged = objectMapper.readTree(mockMvc.perform(get("/api/v1/training-sessions/{id}", recorded.at("/id").asLong())
                .session(session)).andReturn().getResponse().getContentAsString());
        assertEquals(3, merged.at("/exercises").size());
        assertEquals(1200, merged.at("/exercises/2/sets/0/durationSeconds").asInt());

        // 他人の記録には出ない
        MockHttpSession otherSession = login(other);
        mockMvc.perform(get("/api/v1/training-sessions").session(otherSession)).andExpect(jsonPath("$.totalElements").value(0));

        JsonNode recent = body(mcp(url, call("list_recent_workouts", Map.of("limit", 3))));
        assertTrue(recent.at("/result/content/0/text").asText().contains("トレッドミル: 20分"), recent.toString());
    }

    @Test
    void savesNothingWhenAnExerciseCannotBeMatched() throws Exception {
        MockHttpSession session = login(owner);
        String url = issue(session);
        JsonNode result = body(mcp(url, call("record_workout", Map.of(
                "exercises", List.of(
                        Map.of("exercise", "ベンチプレス", "sets", List.of(Map.of("weightKg", 60, "reps", 10))),
                        Map.of("exercise", "デッドリフト", "sets", List.of(Map.of("weightKg", 100, "reps", 5))))))));
        assertTrue(result.at("/result/isError").asBoolean());
        assertTrue(result.at("/result/content/0/text").asText().contains("デッドリフト"));
        mockMvc.perform(get("/api/v1/training-sessions").session(session)).andExpect(jsonPath("$.totalElements").value(0));

        // 回数の種目に時間を渡すなど、種目に合わない書き方も保存しない
        JsonNode wrongUnit = body(mcp(url, call("record_workout", Map.of(
                "exercises", List.of(Map.of("exercise", "トレッドミル", "sets", List.of(Map.of("reps", 10))))))));
        assertTrue(wrongUnit.at("/result/isError").asBoolean());
        assertTrue(wrongUnit.at("/result/content/0/text").asText().contains("minutes"));

        // 日付を省くと日本時間の今日。体重が無ければ推定なしで記録する
        JsonNode today = body(mcp(url, call("record_workout", Map.of(
                "exercises", List.of(Map.of("exercise", "ラットプルダウン", "sets", List.of(Map.of("weightKg", 40, "reps", 12))))))));
        assertFalse(today.at("/result/isError").asBoolean(), today.toString());
        assertTrue(today.at("/result/content/0/text").asText().contains("体重が未登録"));
        mockMvc.perform(get("/api/v1/training-sessions").session(session))
                .andExpect(jsonPath("$.content[0].trainingDate").value(LocalDate.now(ZoneId.of("Asia/Tokyo")).toString()));
    }

    @Test
    void recordsTheDayInTheUsersOwnFormat() throws Exception {
        // 利用者が送る予定の形（2026-12-24）: ストレッチ（分）、背筋 腹斜筋、アダクション・アブダクション（同じマシン）
        MockHttpSession session = login(owner);
        String url = issue(session);
        JsonNode result = body(mcp(url, call("record_workout", Map.of(
                "date", "2026-11-29",
                "exercises", List.of(
                        Map.of("exercise", "ストレッチ", "sets", List.of(Map.of("minutes", 15))),
                        Map.of("exercise", "バックエクステンション", "sets", List.of(Map.of("weightKg", 38.5, "reps", 30))),
                        Map.of("exercise", "背筋 腹斜筋", "sets", List.of(Map.of("reps", 30))),
                        Map.of("exercise", "アダクション", "sets", List.of(Map.of("weightKg", 45, "reps", 20))),
                        Map.of("exercise", "アブダクション", "sets", List.of(Map.of("weightKg", 45, "reps", 20))))))));
        assertFalse(result.at("/result/isError").asBoolean(), result.toString());
        String text = result.at("/result/content/0/text").asText();
        assertTrue(text.contains("ストレッチ: 15分"), text);
        assertTrue(text.contains("バックエクステンション: 38.5kg×30回"), text);
        assertTrue(text.contains("背筋台（腹斜筋）: 30回"), text);
        assertTrue(text.contains("ヒップアブダクション・アダクション（アダクション）: 45kg×20回"), text);
        assertTrue(text.contains("ヒップアブダクション・アダクション（アブダクション）: 45kg×20回"), text);

        JsonNode history = objectMapper.readTree(mockMvc.perform(get("/api/v1/training-sessions").session(session))
                .andReturn().getResponse().getContentAsString());
        assertEquals(5, history.at("/content/0/exercises").size());
        assertEquals(900, history.at("/content/0/exercises/0/sets/0/durationSeconds").asInt());
    }

    @Test
    void recordsTrunkRotationWithWeightAndReps() throws Exception {
        MockHttpSession session = login(owner);
        mockMvc.perform(get("/api/v1/exercises").param("q", "トランクローテーション").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].category").value("腹"))
                .andExpect(jsonPath("$[0].recordType").value("REP"))
                .andExpect(jsonPath("$[0].calorieBases[0]").value("REP"))
                .andExpect(jsonPath("$[0].calorieBases[1]").value("MINUTE"));

        JsonNode result = body(mcp(issue(session), call("record_workout", Map.of(
                "date", "2026-11-08",
                "exercises", List.of(Map.of("exercise", "トランクローテーション",
                        "sets", List.of(Map.of("weightKg", 11.3, "reps", 40))))))));
        assertFalse(result.at("/result/isError").asBoolean(), result.toString());
        String text = result.at("/result/content/0/text").asText();
        assertTrue(text.contains("トランクローテーション: 11.3kg×40回"), text);
    }

    @Test
    void recordsBodyMeasurementsOnceInJapanTime() throws Exception {
        String url = issue(login(owner));
        Map<String, Object> arguments = Map.of("measurements", List.of(
                Map.of("date", "2025-07-10", "time", "06:23", "weightKg", 70.1, "bodyFatPct", 20.2),
                Map.of("date", "2025-07-10", "time", "06:26", "weightKg", 70.1, "bodyFatPct", 20.0)));
        JsonNode first = body(mcp(url, call("record_body_measurements", arguments)));
        assertFalse(first.at("/result/isError").asBoolean(), first.toString());
        assertTrue(first.at("/result/content/0/text").asText().contains("4 件登録"), first.toString());

        // 同じ内容を送り直しても二重にならず、同じ日時の違う値は上書きしない
        String again = body(mcp(url, call("record_body_measurements", arguments))).at("/result/content/0/text").asText();
        assertTrue(again.contains("0 件登録") && again.contains("登録済みの 4 件"), again);
        String conflict = body(mcp(url, call("record_body_measurements", Map.of("measurements", List.of(
                Map.of("date", "2025-07-10", "time", "06:23", "weightKg", 71))))))
                .at("/result/content/0/text").asText();
        assertTrue(conflict.contains("登録済み 70.1 / 今回 71"), conflict);

        assertEquals(4, countMeasurements(owner));
        assertEquals(0, countMeasurements(other));
        // 06:23（日本時間）はUTCの前日21:23
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM body_measurements bm JOIN users u ON u.id = bm.user_id "
                + "WHERE u.username = ? AND bm.measured_at = ?", Integer.class, owner,
                java.sql.Timestamp.from(java.time.Instant.parse("2025-07-09T21:23:00Z"))));
    }

    @Test
    void savesNoBodyMeasurementWhenOneIsInvalid() throws Exception {
        String url = issue(login(owner));
        JsonNode result = body(mcp(url, call("record_body_measurements", Map.of("measurements", List.of(
                Map.of("date", "2025-07-11", "weightKg", 70.2),
                Map.of("date", "2025-07-12", "weightKg", 9999))))));
        assertTrue(result.at("/result/isError").asBoolean(), result.toString());
        assertEquals(0, countMeasurements(owner));
    }

    private int countMeasurements(String username) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM body_measurements bm JOIN users u ON u.id = bm.user_id WHERE u.username = ?",
                Integer.class, username);
    }

    @Test
    void deletingTheAccountRemovesTheKey() throws Exception {
        MockHttpSession session = login(owner);
        String url = issue(session);
        mockMvc.perform(delete("/api/v1/auth/me").session(session).with(csrf())
                        .contentType("application/json").content("{\"password\":\"test-password-123\"}"))
                .andExpect(status().isNoContent());
        assertEquals(404, mcp(url, rpc("ping", Map.of())).getResponse().getStatus());
    }

    private String issue(MockHttpSession session) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/auth/me/connector").session(session).with(csrf()))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).path("url").asText();
    }

    private MvcResult mcp(String url, String payload) throws Exception {
        return mockMvc.perform(post(path(url))
                        .contentType("application/json")
                        .header("Accept", "application/json, text/event-stream")
                        .content(payload))
                .andReturn();
    }

    private static String path(String url) {
        return url.substring(url.indexOf("/mcp/"));
    }

    private String rpc(String method, Map<String, Object> params) throws Exception {
        return objectMapper.writeValueAsString(Map.of("jsonrpc", "2.0", "id", 1, "method", method, "params", params));
    }

    private String call(String tool, Map<String, Object> arguments) throws Exception {
        return rpc("tools/call", Map.of("name", tool, "arguments", arguments));
    }

    private JsonNode body(MvcResult result) throws Exception {
        assertEquals(200, result.getResponse().getStatus());
        return objectMapper.readTree(result.getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
    }

    private MockHttpSession login(String username) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/v1/auth/login")
                        .with(csrf())
                        .contentType("application/json")
                        .content(objectMapper.writeValueAsString(Map.of("username", username, "password", "test-password-123"))))
                .andExpect(status().isOk())
                .andReturn();
        return (MockHttpSession) result.getRequest().getSession(false);
    }
}
