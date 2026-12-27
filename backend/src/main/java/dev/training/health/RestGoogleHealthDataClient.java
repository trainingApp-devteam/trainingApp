package dev.training.health;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

// Google Health API v4（https://health.googleapis.com）への実際の通信。ここで読むのは、体重・身長・歩数の3つだけ
@Component
public class RestGoogleHealthDataClient implements GoogleHealthDataClient {
    private static final String BASE = "https://health.googleapis.com/v4/users/me/dataTypes/";
    // 1回の呼び出しの上限（ページをたどる回数）。想定外に続いても、止まらずに膨らまないようにする
    private static final int MAX_PAGES = 20;
    // dailyRollUp は、期間が最大90日
    private static final int ROLLUP_MAX_DAYS = 90;

    private final RestClient http;
    private final ObjectMapper mapper = new ObjectMapper();

    @Autowired
    public RestGoogleHealthDataClient() {
        this(defaultHttp());
    }

    RestGoogleHealthDataClient(RestClient http) {
        this.http = http;
    }

    private static RestClient defaultHttp() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(5));
        factory.setReadTimeout(Duration.ofSeconds(20));
        return RestClient.builder().requestFactory(factory).build();
    }

    @Override
    public List<WeightSample> listWeights(String accessToken, Instant from) {
        List<WeightSample> samples = new ArrayList<>();
        String filter = "weight.sample_time.physical_time >= \"" + from + "\"";
        String pageToken = null;
        for (int page = 0; page < MAX_PAGES; page++) {
            StringBuilder uri = new StringBuilder(BASE).append("weight/dataPoints?pageSize=1000&filter=")
                    .append(java.net.URLEncoder.encode(filter, java.nio.charset.StandardCharsets.UTF_8));
            if (pageToken != null) {
                uri.append("&pageToken=").append(java.net.URLEncoder.encode(pageToken, java.nio.charset.StandardCharsets.UTF_8));
            }
            JsonNode body = get(accessToken, uri.toString());
            for (JsonNode point : body.path("dataPoints")) {
                JsonNode weight = point.path("weight");
                JsonNode grams = weight.path("weightGrams");
                Instant time = parseInstant(weight.path("sampleTime").path("physicalTime").asText(null));
                if (grams.isNumber() && time != null) {
                    samples.add(new WeightSample(time, BigDecimal.valueOf(grams.asDouble()).divide(BigDecimal.valueOf(1000), 3, RoundingMode.HALF_UP)));
                }
            }
            pageToken = body.path("nextPageToken").asText("");
            if (pageToken.isEmpty()) {
                break;
            }
        }
        return samples;
    }

    @Override
    public Optional<BigDecimal> latestHeightCm(String accessToken) {
        Instant latestTime = null;
        BigDecimal latest = null;
        String pageToken = null;
        for (int page = 0; page < MAX_PAGES; page++) {
            String uri = BASE + "height/dataPoints?pageSize=1000"
                    + (pageToken == null ? "" : "&pageToken=" + java.net.URLEncoder.encode(pageToken, java.nio.charset.StandardCharsets.UTF_8));
            JsonNode body = get(accessToken, uri);
            for (JsonNode point : body.path("dataPoints")) {
                JsonNode height = point.path("height");
                Instant time = parseInstant(height.path("sampleTime").path("physicalTime").asText(null));
                String millimeters = height.path("heightMillimeters").asText(null);
                if (time == null || millimeters == null) {
                    continue;
                }
                try {
                    BigDecimal cm = new BigDecimal(millimeters).divide(BigDecimal.TEN, 1, RoundingMode.HALF_UP);
                    if (latestTime == null || time.isAfter(latestTime)) {
                        latestTime = time;
                        latest = cm;
                    }
                } catch (NumberFormatException ignored) {
                    // 読めない値は飛ばす
                }
            }
            pageToken = body.path("nextPageToken").asText("");
            if (pageToken.isEmpty()) {
                break;
            }
        }
        return Optional.ofNullable(latest);
    }

    @Override
    public List<DaySteps> dailySteps(String accessToken, LocalDate from, LocalDate toExclusive) {
        List<DaySteps> days = new ArrayList<>();
        LocalDate start = from;
        while (start.isBefore(toExclusive)) {
            LocalDate end = start.plusDays(ROLLUP_MAX_DAYS).isBefore(toExclusive) ? start.plusDays(ROLLUP_MAX_DAYS) : toExclusive;
            String pageToken = null;
            for (int page = 0; page < MAX_PAGES; page++) {
                ObjectNode request = mapper.createObjectNode();
                request.put("windowSizeDays", 1);
                ObjectNode range = request.putObject("range");
                putCivilDate(range.putObject("start"), start);
                putCivilDate(range.putObject("end"), end);
                if (pageToken != null) {
                    request.put("pageToken", pageToken);
                }
                JsonNode body = post(accessToken, BASE + "steps/dataPoints:dailyRollUp", request);
                for (JsonNode point : body.path("rollupDataPoints")) {
                    JsonNode date = point.path("civilStartTime").path("date");
                    String count = point.path("steps").path("countSum").asText(null);
                    if (!date.hasNonNull("year") || !date.hasNonNull("month") || !date.hasNonNull("day") || count == null) {
                        continue;
                    }
                    try {
                        days.add(new DaySteps(LocalDate.of(date.path("year").asInt(), date.path("month").asInt(), date.path("day").asInt()),
                                Long.parseLong(count)));
                    } catch (NumberFormatException | java.time.DateTimeException ignored) {
                        // 読めない値は飛ばす
                    }
                }
                pageToken = body.path("nextPageToken").asText("");
                if (pageToken.isEmpty()) {
                    break;
                }
            }
            start = end;
        }
        return days;
    }

    private static void putCivilDate(ObjectNode target, LocalDate date) {
        ObjectNode value = target.putObject("date");
        value.put("year", date.getYear());
        value.put("month", date.getMonthValue());
        value.put("day", date.getDayOfMonth());
    }

    private JsonNode get(String accessToken, String uri) {
        return call(() -> http.get().uri(java.net.URI.create(uri))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken)
                .accept(MediaType.APPLICATION_JSON)
                .retrieve().body(JsonNode.class));
    }

    private JsonNode post(String accessToken, String uri, JsonNode request) {
        return call(() -> http.post().uri(java.net.URI.create(uri))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + accessToken)
                .contentType(MediaType.APPLICATION_JSON)
                .accept(MediaType.APPLICATION_JSON)
                .body(request)
                .retrieve().body(JsonNode.class));
    }

    private JsonNode call(java.util.function.Supplier<JsonNode> request) {
        try {
            JsonNode body = request.get();
            return body == null ? mapper.createObjectNode() : body;
        } catch (RestClientResponseException e) {
            if (isNotLinked(e.getResponseBodyAsString())) {
                throw new NotLinkedException();
            }
            throw new UpstreamException("Google Health API が " + e.getStatusCode().value() + " を返しました", e);
        } catch (RestClientException e) {
            throw new UpstreamException("Google Health API に接続できませんでした", e);
        }
    }

    // 400 FAILED_PRECONDITION の details に reason=ACCOUNT_NOT_LINKED が入る
    private boolean isNotLinked(String body) {
        try {
            JsonNode details = mapper.readTree(body).path("error").path("details");
            if (details instanceof ArrayNode array) {
                for (JsonNode detail : array) {
                    if ("ACCOUNT_NOT_LINKED".equals(detail.path("reason").asText())) {
                        return true;
                    }
                }
            }
        } catch (Exception ignored) {
            // JSONでなければ、登録の問題ではない
        }
        return false;
    }

    private static Instant parseInstant(String text) {
        if (text == null) {
            return null;
        }
        try {
            return Instant.parse(text);
        } catch (DateTimeParseException e) {
            return null;
        }
    }
}
