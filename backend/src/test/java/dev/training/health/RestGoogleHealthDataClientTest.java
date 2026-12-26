package dev.training.health;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

// Google Health API の応答（公式の API 定義の形）を、体重・身長・歩数として正しく読み取れること
class RestGoogleHealthDataClientTest {
    private MockRestServiceServer server;
    private RestGoogleHealthDataClient client;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        client = new RestGoogleHealthDataClient(builder.build());
    }

    @Test
    void readsWeightsInGramsAsKilogramsAndSendsTheTokenAndATimeFilter() {
        server.expect(requestTo(org.hamcrest.Matchers.startsWith("https://health.googleapis.com/v4/users/me/dataTypes/weight/dataPoints?pageSize=1000&filter=")))
                .andExpect(method(HttpMethod.GET))
                .andExpect(header("Authorization", "Bearer token-1"))
                .andRespond(withSuccess("""
                        {"dataPoints":[
                          {"weight":{"weightGrams":70400,"sampleTime":{"physicalTime":"2026-12-20T22:30:00Z","utcOffset":"32400s"}}},
                          {"weight":{"weightGrams":69850.5,"sampleTime":{"physicalTime":"2026-12-22T22:10:00.500Z","utcOffset":"32400s"}}},
                          {"weight":{"sampleTime":{"physicalTime":"2026-12-23T00:00:00Z"}}}
                        ]}
                        """, MediaType.APPLICATION_JSON));

        List<GoogleHealthDataClient.WeightSample> weights = client.listWeights("token-1", Instant.parse("2026-12-01T00:00:00Z"));

        // 体重の値が無い点は飛ばす
        assertEquals(2, weights.size());
        assertEquals(new BigDecimal("70.400"), weights.get(0).kg());
        assertEquals(Instant.parse("2026-12-20T22:30:00Z"), weights.get(0).time());
        assertEquals(new BigDecimal("69.851"), weights.get(1).kg());
        server.verify();
    }

    @Test
    void followsThePagesOfTheWeights() {
        server.expect(requestTo(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString("pageToken"))))
                .andRespond(withSuccess("""
                        {"dataPoints":[{"weight":{"weightGrams":70000,"sampleTime":{"physicalTime":"2026-12-20T00:00:00Z"}}}],"nextPageToken":"next-1"}
                        """, MediaType.APPLICATION_JSON));
        server.expect(requestTo(org.hamcrest.Matchers.containsString("pageToken=next-1")))
                .andRespond(withSuccess("""
                        {"dataPoints":[{"weight":{"weightGrams":69000,"sampleTime":{"physicalTime":"2026-12-21T00:00:00Z"}}}]}
                        """, MediaType.APPLICATION_JSON));

        assertEquals(2, client.listWeights("t", Instant.parse("2026-12-01T00:00:00Z")).size());
        server.verify();
    }

    @Test
    void readsTheLatestHeightInMillimetersAsCentimeters() {
        server.expect(requestTo("https://health.googleapis.com/v4/users/me/dataTypes/height/dataPoints?pageSize=1000"))
                .andRespond(withSuccess("""
                        {"dataPoints":[
                          {"height":{"heightMillimeters":"1700","sampleTime":{"physicalTime":"2025-01-01T00:00:00Z"}}},
                          {"height":{"heightMillimeters":"1715","sampleTime":{"physicalTime":"2026-06-01T00:00:00Z"}}},
                          {"height":{"heightMillimeters":"1690","sampleTime":{"physicalTime":"2024-01-01T00:00:00Z"}}}
                        ]}
                        """, MediaType.APPLICATION_JSON));

        assertEquals(Optional.of(new BigDecimal("171.5")), client.latestHeightCm("t"));
    }

    @Test
    void returnsNoHeightWhenThereIsNoDataPoint() {
        server.expect(requestTo("https://health.googleapis.com/v4/users/me/dataTypes/height/dataPoints?pageSize=1000"))
                .andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));

        assertEquals(Optional.empty(), client.latestHeightCm("t"));
    }

    @Test
    void readsTheDailyStepsFromTheRollupWithTheCivilDateRange() {
        server.expect(requestTo("https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:dailyRollUp"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("Authorization", "Bearer token-2"))
                .andExpect(jsonPath("$.windowSizeDays").value(1))
                .andExpect(jsonPath("$.range.start.date.year").value(2026))
                .andExpect(jsonPath("$.range.start.date.month").value(12))
                .andExpect(jsonPath("$.range.start.date.day").value(20))
                .andExpect(jsonPath("$.range.end.date.day").value(28))
                .andRespond(withSuccess("""
                        {"rollupDataPoints":[
                          {"civilStartTime":{"date":{"year":2026,"month":12,"day":25}},"steps":{"countSum":"8123"}},
                          {"civilStartTime":{"date":{"year":2026,"month":12,"day":26}},"steps":{"countSum":"10456"}},
                          {"civilStartTime":{"date":{"year":2026,"month":12,"day":27}}}
                        ]}
                        """, MediaType.APPLICATION_JSON));

        List<GoogleHealthDataClient.DaySteps> steps = client.dailySteps("token-2", LocalDate.of(2026, 12, 20), LocalDate.of(2026, 12, 28));

        // 歩数の無い日は飛ばす
        assertEquals(List.of(
                new GoogleHealthDataClient.DaySteps(LocalDate.of(2026, 12, 25), 8123),
                new GoogleHealthDataClient.DaySteps(LocalDate.of(2026, 12, 26), 10456)), steps);
        server.verify();
    }

    @Test
    void splitsALongRangeIntoWindowsOfAtMost90Days() {
        // 100日 → 90日 + 10日の2回
        server.expect(requestTo("https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:dailyRollUp"))
                .andExpect(jsonPath("$.range.start.date.month").value(1))
                .andExpect(jsonPath("$.range.end.date.month").value(4))
                .andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));
        server.expect(requestTo("https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:dailyRollUp"))
                .andExpect(jsonPath("$.range.start.date.month").value(4))
                .andExpect(jsonPath("$.range.end.date.month").value(4))
                .andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));

        client.dailySteps("t", LocalDate.of(2026, 1, 1), LocalDate.of(2026, 4, 11));

        server.verify();
    }

    @Test
    void recognizesAnAccountThatIsNotLinkedToGoogleHealth() {
        server.expect(requestTo(org.hamcrest.Matchers.containsString("/weight/dataPoints")))
                .andRespond(withStatus(HttpStatus.BAD_REQUEST).contentType(MediaType.APPLICATION_JSON).body("""
                        {"error":{"status":"FAILED_PRECONDITION","message":"The account is not linked to Google Health.","code":400,
                         "details":[{"reason":"ACCOUNT_NOT_LINKED","@type":"type.googleapis.com/google.rpc.ErrorInfo","domain":"health.googleapis.com"}]}}
                        """));

        assertThrows(GoogleHealthDataClient.NotLinkedException.class, () -> client.listWeights("t", Instant.parse("2026-12-01T00:00:00Z")));
    }

    @Test
    void treatsOtherErrorsAsUpstreamFailures() {
        server.expect(requestTo(org.hamcrest.Matchers.containsString("/steps/dataPoints:dailyRollUp")))
                .andRespond(withStatus(HttpStatus.INTERNAL_SERVER_ERROR).body("oops"));

        assertThrows(GoogleHealthDataClient.UpstreamException.class,
                () -> client.dailySteps("t", LocalDate.of(2026, 12, 20), LocalDate.of(2026, 12, 28)));
    }
}
