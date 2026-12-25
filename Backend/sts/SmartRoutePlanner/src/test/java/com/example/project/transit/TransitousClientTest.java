package com.example.project.transit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.queryParam;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.net.SocketTimeoutException;
import java.time.LocalDateTime;

import org.hamcrest.Matchers;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.client.ResponseActions;
import org.springframework.web.client.RestClient;

import com.example.project.global.exception.ExternalApiUnavailableException;
import com.example.project.transit.TransitLegRequest.Point;

/** 응답 견본은 MOTIS 공개 명세(openapi.yaml)의 필드로 만들었습니다. 실제 Transitous는 부르지 않습니다. */
class TransitousClientTest {

    static final TransitLegRequest REQUEST = new TransitLegRequest(new Point(35.6812, 139.7671), new Point(35.1027, 138.8597),
            LocalDateTime.parse("2026-12-28T09:30"));

    MockRestServiceServer server;
    TransitousClient client;

    @BeforeEach
    void setUp() {
        TransitProperties properties = new TransitProperties("trip@example.invalid", null, null, null, null);
        RestClient.Builder builder = TransitousClient.configure(RestClient.builder(), properties);
        server = MockRestServiceServer.bindTo(builder).build();
        client = new TransitousClient(builder.build());
    }

    static String trip(String start, int seconds, int transfers, String... lines) {
        StringBuilder legs = new StringBuilder("{\"mode\":\"WALK\",\"duration\":180}");
        for (String line : lines) {
            legs.append(",{\"mode\":\"HIGHSPEED_RAIL\",\"displayName\":\"").append(line).append("\"}");
        }
        return "{\"startTime\":\"" + start + "\",\"duration\":" + seconds + ",\"transfers\":" + transfers + ",\"legs\":[" + legs + "]}";
    }

    private ResponseActions expectPlan() {
        return server.expect(requestTo(Matchers.startsWith("https://api.transitous.org/api/v5/plan?")));
    }

    private void answer(String... itineraries) {
        expectPlan().andRespond(withSuccess("{\"direct\":[],\"itineraries\":[" + String.join(",", itineraries) + "]}", MediaType.APPLICATION_JSON));
    }

    @Test
    @DisplayName("좌표, 일본 시각을 바꾼 UTC 시각, 앱 이름과 버전과 연락처를 보낸다")
    void sendsPlanRequest() {
        expectPlan().andExpect(method(HttpMethod.GET))
                .andExpect(queryParam("fromPlace", "35.6812,139.7671"))
                .andExpect(queryParam("toPlace", "35.1027,138.8597"))
                .andExpect(queryParam("time", "2026-12-28T00:30:00Z"))
                .andExpect(queryParam("searchWindow", "3600"))
                .andExpect(header("User-Agent", Matchers.matchesPattern("RoutePick/\\S+ \\(trip@example\\.invalid\\)")))
                .andRespond(withSuccess("{\"itineraries\":[]}", MediaType.APPLICATION_JSON));

        assertThat(client.plan(REQUEST)).isEqualTo(TransitLegResponse.none());
        server.verify();
    }

    @Test
    @DisplayName("60분 안에 떠나는 것 중 가장 짧은 것을 고르고, 초는 분으로 올린다")
    void picksShortestWithinAnHour() {
        answer(trip("2026-12-28T00:40:00Z", 4200, 0, "東海道線"),
                trip("2026-12-28T01:30:00Z", 3481, 1, "こだま 713", "東海道線", "東海道線"),
                trip("2026-12-28T01:31:00Z", 600, 0, "늦게 떠남"),
                trip("2026-12-28T00:29:00Z", 600, 0, "이미 떠남"));

        TransitLegResponse found = client.plan(REQUEST);

        assertThat(found.status()).isEqualTo("found");
        assertThat(found.min()).isEqualTo(59);
        assertThat(found.transfers()).isEqualTo(1);
        assertThat(found.lines()).containsExactly("こだま 713", "東海道線");
        assertThat(found.source()).isEqualTo("transitous");
    }

    @Test
    @DisplayName("같은 시간이면 환승이 적은 것을 고르고, 취소된 열차와 하루를 넘는 경로는 뺀다")
    void skipsCancelledAndPrefersFewerTransfers() {
        String cancelled = trip("2026-12-28T00:40:00Z", 60, 0, "취소").replace("\"displayName\"", "\"cancelled\":true,\"displayName\"");
        answer(cancelled, trip("2026-12-28T00:40:00Z", 3600, 2, "A"), trip("2026-12-28T00:50:00Z", 3600, 0, "B"));
        assertThat(client.plan(REQUEST).lines()).containsExactly("B");

        server.reset();
        answer(cancelled, trip("2026-12-28T00:40:00Z", 86_401, 0, "너무 김"));
        assertThat(client.plan(REQUEST).status()).isEqualTo("none");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "[]", "{}", "{\"itineraries\":null}", "not json", "{\"itineraries\":[{}]}",
            "{\"itineraries\":[{\"startTime\":\"어제\",\"duration\":60,\"transfers\":0,\"legs\":[]}]}",
            "{\"itineraries\":[{\"startTime\":\"2026-12-28T00:40:00Z\",\"duration\":\"60\",\"transfers\":0,\"legs\":[]}]}"})
    @DisplayName("깨진 응답은 결과 없음이 아니라 실패다")
    void brokenAnswerIsFailure(String body) {
        expectPlan().andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
        assertFails();
    }

    @Test
    @DisplayName("거절, 서버 오류, 시간 초과는 실패이고 좌표와 연락처를 예외에 남기지 않는다")
    void upstreamFailure() {
        expectPlan().andRespond(withServerError());
        assertFails();
        server.reset();
        expectPlan().andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS));
        assertFails();
        server.reset();
        expectPlan().andRespond(withException(new SocketTimeoutException("Read timed out")));
        assertFails();
    }

    private void assertFails() {
        assertThatThrownBy(() -> client.plan(REQUEST)).isInstanceOfSatisfying(ExternalApiUnavailableException.class, e -> {
            assertThat(e.getMessage()).doesNotContain("35.").doesNotContain("trip@");
            assertThat(e.getCause()).isNull();
        });
    }
}
