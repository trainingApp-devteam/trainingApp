package dev.training.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import io.swagger.v3.oas.annotations.Hidden;

// Claude（チャット）のカスタムコネクタ用のMCPサーバー（Streamable HTTP、状態を持たないJSON応答だけ）。
// URLの末尾の鍵（ConnectorTokenControllerで発行）で利用者を決める。鍵が違えば404にし、存在を明かさない。
// 種目名と数値の読み取りはClaudeが行い、このサーバーは構造化された入力を受け取って記録する
@Hidden
@RestController
@RequestMapping("/mcp/{token}")
public class McpController {
    static final String LATEST_PROTOCOL = "2025-06-18";
    private static final Set<String> PROTOCOLS = Set.of("2025-06-18", "2025-03-26", "2024-11-05");
    private static final String INSTRUCTIONS = """
            TrainingApp（筋トレ記録アプリ）に、利用者がチャットで伝えたトレーニングと体重・体脂肪率を記録します。
            「ベンチプレス 60kg×10回×3セット」は exercise=ベンチプレス, sets=[{weightKg:60, reps:10, count:3}] にします。
            セットごとに重さや回数が違えば、sets に1件ずつ並べます。自重なら weightKg を省きます。
            有酸素マシン（トレッドミル等）とストレッチは reps ではなく minutes で指定します。
            「45kg 20」のように重さと数字だけなら、20回を1セットとして扱います。
            アダクションとアブダクションは同じマシン（ヒップアブダクション・アダクション）なので、それぞれ別の種目として並べ、note に「アダクション」「アブダクション」と書きます。
            「背筋 腹斜筋」のように種目名と部位を並べたものは、種目名（背筋→背筋台）で記録し、部位を note に書きます。
            種目は標準種目だけです。迷ったら list_exercises で確かめ、当てはまらなければ利用者に聞いてください。
            日付を言われなければ省略します（日本時間の今日）。「昨日」などは日付にして渡します。
            記録したら、結果の内容を利用者に短く伝えます。
            体重・体脂肪率は record_body_measurements で記録します。体重計アプリの画面の画像が送られたら、
            日付・時刻・体重・体脂肪率を読み取り、まとめて1回で渡します。年が画面から分からなければ利用者に聞きます。
            筋肉量など、それ以外の項目は記録できません。""";

    private final ObjectMapper objectMapper;
    private final JdbcTemplate jdbc;
    private final ConnectorRecorder recorder;
    private final ConnectorBodyRecorder bodyRecorder;
    private final TrainingSessionController sessions;
    private final ZoneId zone;
    private final String version;

    public McpController(ObjectMapper objectMapper, JdbcTemplate jdbc, ConnectorRecorder recorder,
            ConnectorBodyRecorder bodyRecorder, TrainingSessionController sessions,
            @Value("${trainingapp.connector.time-zone:Asia/Tokyo}") String zone,
            @Value("${trainingapp.connector.version:1.0.0}") String version) {
        this.objectMapper = objectMapper;
        this.jdbc = jdbc;
        this.recorder = recorder;
        this.bodyRecorder = bodyRecorder;
        this.sessions = sessions;
        this.zone = ZoneId.of(zone);
        this.version = version;
    }

    @PostMapping
    ResponseEntity<Object> post(@PathVariable String token, @RequestBody(required = false) String payload) {
        Long userId = userIdFor(token);
        if (userId == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).build();
        }
        JsonNode request;
        try {
            request = objectMapper.readTree(payload == null ? "" : payload);
        } catch (Exception exception) {
            return json(error(null, -32700, "Parse error"));
        }
        if (request == null || !request.isObject()) {
            return json(error(null, -32600, "Invalid Request"));
        }
        JsonNode id = request.get("id");
        String method = request.path("method").asText("");
        // 通知（idなし）には本文なしの202で答える
        if (id == null || id.isNull()) {
            return ResponseEntity.accepted().build();
        }
        JsonNode params = request.path("params");
        return switch (method) {
            case "initialize" -> json(result(id, initialize(params)));
            case "ping" -> json(result(id, Map.of()));
            case "tools/list" -> json(result(id, Map.of("tools", tools())));
            case "tools/call" -> json(result(id, callTool(userId, params)));
            default -> json(error(id, -32601, "Method not found: " + method));
        };
    }

    // このURLはPOSTだけ（サーバーからの通知の購読は提供しない）
    @RequestMapping(method = {RequestMethod.GET, RequestMethod.DELETE})
    ResponseEntity<Void> other() {
        return ResponseEntity.status(HttpStatus.METHOD_NOT_ALLOWED).header(HttpHeaders.ALLOW, "POST").build();
    }

    private Long userIdFor(String token) {
        if (token == null || token.length() < 20 || token.length() > 100) {
            return null;
        }
        String hash = ConnectorTokenController.hash(token);
        Long userId = jdbc.query("""
                SELECT t.user_id FROM connector_tokens t JOIN users u ON u.id = t.user_id
                WHERE t.token_hash = ? AND u.status = 'ACTIVE'
                """, (row, index) -> row.getLong(1), hash).stream().findFirst().orElse(null);
        if (userId != null) {
            jdbc.update("UPDATE connector_tokens SET last_used_at = CURRENT_TIMESTAMP(6) WHERE token_hash = ?", hash);
        }
        return userId;
    }

    private Map<String, Object> initialize(JsonNode params) {
        String requested = params.path("protocolVersion").asText("");
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("protocolVersion", PROTOCOLS.contains(requested) ? requested : LATEST_PROTOCOL);
        result.put("capabilities", Map.of("tools", Map.of("listChanged", false)));
        result.put("serverInfo", Map.of("name", "trainingapp", "title", "TrainingApp 筋トレ記録", "version", version));
        result.put("instructions", INSTRUCTIONS);
        return result;
    }

    private List<Map<String, Object>> tools() {
        Map<String, Object> set = new LinkedHashMap<>();
        set.put("type", "object");
        set.put("properties", Map.of(
                "weightKg", Map.of("type", "number", "minimum", 0, "description", "重さ(kg)。自重なら省く"),
                "reps", Map.of("type", "integer", "minimum", 1, "description", "回数（回数で記録する種目）"),
                "minutes", Map.of("type", "number", "exclusiveMinimum", 0, "description", "時間(分)（有酸素マシンなど時間で記録する種目）"),
                "count", Map.of("type", "integer", "minimum", 1, "maximum", 50, "description", "同じ内容のセット数。「×3セット」なら3。省略は1"),
                "rpe", Map.of("type", "integer", "minimum", 1, "maximum", 10, "description", "きつさ(RPE 1〜10)。言われなければ省く")));
        set.put("additionalProperties", false);

        Map<String, Object> exercise = new LinkedHashMap<>();
        exercise.put("type", "object");
        exercise.put("properties", Map.of(
                "exercise", Map.of("type", "string", "description", "種目名（例: ベンチプレス、ラットプルダウン、懸垂）"),
                "sets", Map.of("type", "array", "minItems", 1, "items", set),
                "note", Map.of("type", "string", "maxLength", 500, "description", "この種目のメモ（任意）")));
        exercise.put("required", List.of("exercise", "sets"));
        exercise.put("additionalProperties", false);

        Map<String, Object> recordSchema = new LinkedHashMap<>();
        recordSchema.put("type", "object");
        recordSchema.put("properties", Map.of(
                "date", Map.of("type", "string", "format", "date", "description", "実施日 YYYY-MM-DD。省略すると日本時間の今日"),
                "exercises", Map.of("type", "array", "minItems", 1, "maxItems", 30, "items", exercise),
                "note", Map.of("type", "string", "maxLength", 1000, "description", "その日の記録のメモ（任意）"),
                "newSession", Map.of("type", "boolean", "description",
                        "true なら同じ日の記録があっても別の記録にする。省略時は同じ日の最新の記録の末尾に足す")));
        recordSchema.put("required", List.of("exercises"));
        recordSchema.put("additionalProperties", false);

        List<Map<String, Object>> tools = new ArrayList<>();
        tools.add(tool("record_workout", "トレーニングを記録する",
                "利用者が伝えた種目・重さ・回数（または時間）・セット数をTrainingAppに記録する。"
                        + "同じ日の記録があればその末尾に足す。種目名が標準種目に当たらなければ何も保存せず候補を返す。",
                recordSchema, false));
        Map<String, Object> measurement = new LinkedHashMap<>();
        measurement.put("type", "object");
        measurement.put("properties", Map.of(
                "date", Map.of("type", "string", "format", "date", "description", "測定日 YYYY-MM-DD（日本時間）"),
                "time", Map.of("type", "string", "description", "測定時刻 HH:mm（日本時間）。分からなければ省く"),
                "weightKg", Map.of("type", "number", "description", "体重(kg)"),
                "bodyFatPct", Map.of("type", "number", "description", "体脂肪率(%)")));
        measurement.put("required", List.of("date"));
        measurement.put("additionalProperties", false);
        tools.add(tool("record_body_measurements", "体重・体脂肪率を記録する",
                "体重と体脂肪率をTrainingAppの身体測定に記録する。複数の日時をまとめて渡せる。"
                        + "同じ日時に登録済みの測定は二重に登録せず、上書きもしない。",
                Map.of("type", "object",
                        "properties", Map.of("measurements", Map.of("type", "array", "minItems", 1,
                                "maxItems", ConnectorBodyRecorder.MAX_MEASUREMENTS, "items", measurement)),
                        "required", List.of("measurements"),
                        "additionalProperties", false), false));
        tools.add(tool("list_exercises", "種目の一覧",
                "記録できる標準種目の一覧（部位、回数か時間か）を返す。",
                Map.of("type", "object", "properties", Map.of(), "additionalProperties", false), true));
        tools.add(tool("list_recent_workouts", "最近の記録",
                "最近のトレーニング記録を新しい順に返す（前回の重さの確認や、記録できたかの確認に使う）。",
                Map.of("type", "object",
                        "properties", Map.of("limit", Map.of("type", "integer", "minimum", 1, "maximum", 10,
                                "description", "件数。省略は5")),
                        "additionalProperties", false), true));
        return tools;
    }

    private static Map<String, Object> tool(String name, String title, String description, Map<String, Object> schema, boolean readOnly) {
        Map<String, Object> tool = new LinkedHashMap<>();
        tool.put("name", name);
        tool.put("title", title);
        tool.put("description", description);
        tool.put("inputSchema", schema);
        tool.put("annotations", Map.of("title", title, "readOnlyHint", readOnly, "destructiveHint", false,
                "idempotentHint", readOnly, "openWorldHint", false));
        return tool;
    }

    private Map<String, Object> callTool(long userId, JsonNode params) {
        String name = params.path("name").asText("");
        JsonNode arguments = params.path("arguments");
        try {
            return switch (name) {
                case "record_workout" -> text(recordWorkout(userId, arguments), false);
                case "record_body_measurements" -> text(recordBodyMeasurements(userId, arguments), false);
                case "list_exercises" -> text(listExercises(), false);
                case "list_recent_workouts" -> text(listRecent(userId, arguments), false);
                default -> text("不明なツールです: " + name, true);
            };
        } catch (ConnectorRecorder.InputProblem problem) {
            return text(problem.getMessage(), true);
        } catch (ApiException exception) {
            return text("記録できませんでした（" + exception.getMessage() + " 項目: " + exception.field() + "）。", true);
        }
    }

    @SuppressWarnings("unchecked")
    private String recordWorkout(long userId, JsonNode arguments) {
        Map<String, Object> input = arguments.isObject() ? objectMapper.convertValue(arguments, Map.class) : Map.of();
        LocalDate date;
        Object dateValue = input.get("date");
        if (dateValue == null || String.valueOf(dateValue).isBlank()) {
            date = LocalDate.now(zone);
        } else {
            try {
                date = LocalDate.parse(String.valueOf(dateValue));
            } catch (DateTimeParseException exception) {
                throw new ConnectorRecorder.InputProblem("date は YYYY-MM-DD で指定してください。");
            }
        }
        if (date.isAfter(LocalDate.now(zone).plusDays(1))) {
            throw new ConnectorRecorder.InputProblem("未来の日付には記録できません（" + date + "）。");
        }
        Object note = input.get("note");
        if (note != null && (!(note instanceof String text) || text.length() > 1000)) {
            throw new ConnectorRecorder.InputProblem("note は1000文字以内の文字列で指定してください。");
        }
        if (!(input.get("exercises") instanceof List<?> list)) {
            throw new ConnectorRecorder.InputProblem("exercises を指定してください。");
        }
        List<Map<String, Object>> exercises = new ArrayList<>();
        for (Object item : list) {
            if (!(item instanceof Map<?, ?> map)) {
                throw new ConnectorRecorder.InputProblem("exercises の形が正しくありません。");
            }
            Object exerciseNote = map.get("note");
            if (exerciseNote != null && (!(exerciseNote instanceof String text) || text.length() > 500)) {
                throw new ConnectorRecorder.InputProblem("種目の note は500文字以内の文字列で指定してください。");
            }
            exercises.add((Map<String, Object>) map);
        }
        boolean newSession = Boolean.TRUE.equals(input.get("newSession"));

        ConnectorRecorder.Outcome outcome = recorder.record(userId, date, (String) note, newSession, exercises);
        StringBuilder text = new StringBuilder();
        text.append(outcome.session().get("trainingDate"))
                .append(outcome.appended() ? " の記録に追加しました" : " の記録を作りました")
                .append("（記録ID ").append(outcome.session().get("id")).append("）。\n");
        int skip = ((List<?>) outcome.session().get("exercises")).size() - exercises.size();
        text.append(describeExercises(outcome.session(), skip));
        if (outcome.totalKcal().signum() > 0) {
            text.append("今回の消費カロリー（推定）: 約").append(outcome.totalKcal().stripTrailingZeros().toPlainString()).append("kcal\n");
        }
        if (outcome.caloriesSkippedForWeight()) {
            text.append("体重が未登録のため、消費カロリーは推定していません（アプリの身体測定で体重を登録すると推定されます）。\n");
        }
        return text.toString().trim();
    }

    private String recordBodyMeasurements(long userId, JsonNode arguments) {
        if (!(objectMapper.convertValue(arguments.path("measurements"), Object.class) instanceof List<?> list)) {
            throw new ConnectorRecorder.InputProblem("measurements を指定してください。");
        }
        ConnectorBodyRecorder.Outcome outcome = bodyRecorder.record(userId, list, zone);
        StringBuilder text = new StringBuilder();
        text.append(outcome.first()).append(" 〜 ").append(outcome.last())
                .append(" の測定値を ").append(outcome.added()).append(" 件登録しました。\n");
        if (outcome.alreadyRecorded() > 0) {
            text.append("登録済みの ").append(outcome.alreadyRecorded()).append(" 件は飛ばしました。\n");
        }
        if (!outcome.conflicts().isEmpty()) {
            text.append("同じ日時に違う値があるため登録していません（直すときはアプリの身体測定で編集します）:\n");
            outcome.conflicts().forEach(conflict -> text.append("- ").append(conflict).append("\n"));
        }
        return text.toString().trim();
    }

    private String listExercises() {
        StringBuilder text = new StringBuilder("記録できる標準種目（部位 / 記録の仕方）:\n");
        for (ExerciseNameMatcher.Exercise exercise : recorder.catalog()) {
            text.append("- ").append(exercise.name())
                    .append("（").append(exercise.category() == null ? "-" : exercise.category()).append(" / ")
                    .append("MINUTE".equals(exercise.recordType()) ? "時間(分)" : "回数").append("）\n");
        }
        return text.toString().trim();
    }

    private String listRecent(long userId, JsonNode arguments) {
        int limit = arguments.path("limit").asInt(5);
        if (limit < 1 || limit > 10) {
            limit = 5;
        }
        List<Map<String, Object>> recent = sessions.recentForUser(userId, limit);
        if (recent.isEmpty()) {
            return "まだ記録がありません。";
        }
        StringBuilder text = new StringBuilder();
        for (Map<String, Object> session : recent) {
            text.append("■ ").append(session.get("trainingDate")).append("（記録ID ").append(session.get("id")).append("）\n");
            text.append(describeExercises(session, 0));
        }
        return text.toString().trim();
    }

    // 「- ベンチプレス: 60kg×10回 ×3」のように、同じ内容が続くセットをまとめて書く
    @SuppressWarnings("unchecked")
    private static String describeExercises(Map<String, Object> session, int skip) {
        StringBuilder text = new StringBuilder();
        List<Map<String, Object>> exercises = (List<Map<String, Object>>) session.get("exercises");
        for (Map<String, Object> exercise : exercises.subList(Math.max(0, skip), exercises.size())) {
            List<String> parts = new ArrayList<>();
            String previous = null;
            int run = 0;
            for (Map<String, Object> set : (List<Map<String, Object>>) exercise.get("sets")) {
                String label = setLabel(set);
                if (label.equals(previous)) {
                    run++;
                    continue;
                }
                if (previous != null) {
                    parts.add(run > 1 ? previous + " ×" + run + "セット" : previous);
                }
                previous = label;
                run = 1;
            }
            if (previous != null) {
                parts.add(run > 1 ? previous + " ×" + run + "セット" : previous);
            }
            text.append("- ").append(exercise.get("exerciseName"));
            if (exercise.get("note") instanceof String note && !note.isBlank()) {
                text.append("（").append(note).append("）");
            }
            text.append(": ").append(String.join("、", parts)).append("\n");
        }
        return text.toString();
    }

    private static String setLabel(Map<String, Object> set) {
        StringBuilder label = new StringBuilder();
        if (set.get("weightKg") instanceof BigDecimal weight && weight.signum() > 0) {
            label.append(weight.stripTrailingZeros().toPlainString()).append("kg×");
        }
        if (set.get("reps") != null) {
            label.append(set.get("reps")).append("回");
        } else if (set.get("durationSeconds") instanceof Integer seconds) {
            label.append(seconds % 60 == 0 ? (seconds / 60) + "分" : seconds + "秒");
        }
        if (set.get("rpe") != null) {
            label.append("（RPE").append(set.get("rpe")).append("）");
        }
        return label.toString();
    }

    private static Map<String, Object> text(String text, boolean isError) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("content", List.of(Map.of("type", "text", "text", text)));
        result.put("isError", isError);
        return result;
    }

    private static Map<String, Object> result(JsonNode id, Object result) {
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("jsonrpc", "2.0");
        response.put("id", id);
        response.put("result", result);
        return response;
    }

    private static Map<String, Object> error(JsonNode id, int code, String message) {
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("jsonrpc", "2.0");
        response.put("id", id);
        response.put("error", Map.of("code", code, "message", message));
        return response;
    }

    private static ResponseEntity<Object> json(Object body) {
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(body);
    }
}
