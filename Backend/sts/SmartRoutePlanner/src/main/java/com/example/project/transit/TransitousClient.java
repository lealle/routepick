package com.example.project.transit;

import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import com.example.project.global.exception.ExternalApiUnavailableException;
import com.fasterxml.jackson.databind.JsonNode;

import lombok.extern.slf4j.Slf4j;

/** Transitous의 길 찾기(MOTIS /api/v5/plan)를 부릅니다. 좌표가 로그에 남지 않게 요청 주소와 예외 문구는 기록하지 않습니다. */
@Slf4j
@Component
@EnableConfigurationProperties(TransitProperties.class)
class TransitousClient {

    static final String APP = "RoutePick/1.0";

    private static final Duration WINDOW = Duration.ofMinutes(60);
    private static final ZoneOffset LOCAL = ZoneOffset.ofHours(9); // 일본과 한국
    private static final int MAX_MINUTES = 1440; // 일정에 저장할 수 있는 이동 시간

    private final RestClient restClient;

    @Autowired
    TransitousClient(RestClient.Builder builder, TransitProperties properties) {
        this(configure(builder.requestFactory(requestFactory()), properties).build());
    }

    /** 테스트에서 가짜 서버에 붙인 RestClient를 넣을 때 씁니다. */
    TransitousClient(RestClient restClient) {
        this.restClient = restClient;
    }

    static RestClient.Builder configure(RestClient.Builder builder, TransitProperties properties) {
        return builder.baseUrl(properties.baseUrl())
                .defaultHeader(HttpHeaders.USER_AGENT, APP + " (" + properties.contact() + ")");
    }

    private static SimpleClientHttpRequestFactory requestFactory() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(2));
        factory.setReadTimeout(Duration.ofSeconds(10));
        return factory;
    }

    /** 출발 시각부터 60분 안에 떠나는 것 중 가장 짧은 경로. 응답을 받지 못했거나 읽을 수 없으면 예외를 던집니다. */
    TransitLegResponse plan(TransitLegRequest request) {
        Instant departAt = request.departAt().toInstant(LOCAL);
        try {
            JsonNode body = restClient.get()
                    .uri(uri -> uri.path("/api/v5/plan")
                            .queryParam("fromPlace", place(request.from()))
                            .queryParam("toPlace", place(request.to()))
                            .queryParam("time", departAt.toString())
                            .queryParam("searchWindow", WINDOW.toSeconds())
                            .queryParam("detailedTransfers", false)
                            .build())
                    .accept(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .body(JsonNode.class);
            return shortest(body, departAt);
        } catch (RestClientException | DateTimeException | IllegalStateException e) {
            log.warn("Transitous 조회 실패: {}", e.getClass().getSimpleName());
            throw new ExternalApiUnavailableException("전철 시간을 조회하지 못했습니다. 잠시 후 다시 시도해 주세요.", null);
        }
    }

    private static String place(TransitLegRequest.Point point) {
        return point.lat() + "," + point.lng();
    }

    private static TransitLegResponse shortest(JsonNode body, Instant departAt) {
        JsonNode itineraries = body == null ? null : body.get("itineraries");
        require(itineraries != null && itineraries.isArray());
        JsonNode best = null;
        for (JsonNode trip : itineraries) {
            require(trip.path("duration").isIntegralNumber() && trip.path("transfers").isIntegralNumber() && trip.path("legs").isArray());
            Instant start = OffsetDateTime.parse(trip.path("startTime").asText()).toInstant();
            if (start.isBefore(departAt) || start.isAfter(departAt.plus(WINDOW)) || minutes(trip) > MAX_MINUTES || isCancelled(trip)) {
                continue;
            }
            if (best == null || seconds(trip) < seconds(best)
                    || seconds(trip) == seconds(best) && trip.get("transfers").intValue() < best.get("transfers").intValue()) {
                best = trip;
            }
        }
        return best == null ? TransitLegResponse.none()
                : TransitLegResponse.found((int) minutes(best), best.get("transfers").intValue(), lines(best));
    }

    private static void require(boolean readable) {
        if (!readable) {
            throw new IllegalStateException("읽을 수 없는 응답");
        }
    }

    private static long seconds(JsonNode trip) {
        return trip.get("duration").longValue();
    }

    private static long minutes(JsonNode trip) {
        return (seconds(trip) + 59) / 60;
    }

    private static boolean isCancelled(JsonNode trip) {
        for (JsonNode leg : trip.get("legs")) {
            if (leg.path("cancelled").asBoolean()) {
                return true;
            }
        }
        return false;
    }

    private static List<String> lines(JsonNode trip) {
        List<String> names = new ArrayList<>();
        for (JsonNode leg : trip.get("legs")) {
            String name = leg.path("displayName").asText("").strip();
            if (!name.isEmpty() && !names.contains(name)) {
                names.add(name);
            }
        }
        return names;
    }
}
