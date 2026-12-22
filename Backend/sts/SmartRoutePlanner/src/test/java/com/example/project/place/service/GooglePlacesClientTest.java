package com.example.project.place.service;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.ExpectedCount.times;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.net.SocketTimeoutException;
import java.time.Duration;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import com.example.project.global.exception.ExternalApiUnavailableException;
import com.example.project.global.exception.PlaceApiException;
import com.example.project.global.external.GoogleApiProperties;
import com.example.project.global.external.ResilientCaller;
import com.example.project.place.dto.PlaceRequestDto;

import io.github.resilience4j.circuitbreaker.CircuitBreaker;

/**
 * Google Places 호출의 재시도·서킷 브레이커·예외 변환을 MockRestServiceServer로 검증합니다.
 * 실제 Google은 부르지 않습니다.
 */
class GooglePlacesClientTest {

    private static final String BASE = "http://places.test";
    private static final String URL = BASE + "/v1/places/abc?languageCode=ko";
    private static final String BODY = """
            {"id":"abc","displayName":{"text":"남산타워"},"formattedAddress":"서울",
             "location":{"latitude":37.55,"longitude":126.98},"rating":4.5,"userRatingCount":10,
             "types":["tourist_attraction"],"photos":[{"name":"places/abc/photos/1"}]}
            """;

    private RestTemplate restTemplate;
    private MockRestServiceServer server;

    @BeforeEach
    void setUp() {
        restTemplate = new RestTemplate();
        server = MockRestServiceServer.bindTo(restTemplate).build();
    }

    /** 테스트에서는 대기 시간을 1ms로 줄입니다. */
    private static GoogleApiProperties props(int maxAttempts, int minCalls) {
        return new GoogleApiProperties(BASE, BASE, Duration.ofSeconds(1), Duration.ofSeconds(1),
                new GoogleApiProperties.Retry(maxAttempts, Duration.ofMillis(1)),
                new GoogleApiProperties.CircuitBreaker(50f, 10, minCalls, Duration.ofMinutes(1)));
    }

    private GooglePlacesClient client(ResilientCaller caller, GoogleApiProperties props) {
        return new GooglePlacesClient(restTemplate, caller, props, "test-key");
    }

    private GooglePlacesClient client(int maxAttempts, int minCalls) {
        GoogleApiProperties p = props(maxAttempts, minCalls);
        return client(ResilientCaller.of("googlePlaces", p), p);
    }

    @Test
    void 정상_응답을_DTO로_바꾼다() {
        server.expect(once(), requestTo(URL))
                .andExpect(method(HttpMethod.GET))
                .andExpect(header("X-Goog-Api-Key", "test-key"))
                // 저장할 수 없는 사진 이름은 요청하지 않습니다
                .andExpect(header("X-Goog-FieldMask", not(containsString("photos"))))
                .andRespond(withSuccess(BODY, MediaType.APPLICATION_JSON));

        PlaceRequestDto dto = client(3, 10).fetchPlaceDetails("abc");

        assertThat(dto.getGooglePlaceId()).isEqualTo("abc");
        assertThat(dto.getName()).isEqualTo("남산타워");
        assertThat(dto.getLat()).isEqualTo(37.55);
        server.verify();
    }

    @Test
    void 서버_오류_두_번_뒤_성공하면_재시도로_복구한다() {
        server.expect(times(2), requestTo(URL)).andRespond(withServerError());
        server.expect(once(), requestTo(URL)).andRespond(withSuccess(BODY, MediaType.APPLICATION_JSON));

        PlaceRequestDto dto = client(3, 10).fetchPlaceDetails("abc");

        assertThat(dto.getGooglePlaceId()).isEqualTo("abc");
        server.verify(); // 정확히 3번 호출
    }

    @Test
    void 타임아웃이_계속되면_재시도_후_503_예외로_바꾼다() {
        server.expect(times(3), requestTo(URL))
                .andRespond(withException(new SocketTimeoutException("Read timed out")));

        assertThatThrownBy(() -> client(3, 10).fetchPlaceDetails("abc"))
                .isInstanceOf(ExternalApiUnavailableException.class);
        server.verify();
    }

    @Test
    void 없는_placeId_404는_재시도하지_않고_400용_예외로_끝낸다() {
        server.expect(once(), requestTo(URL)).andRespond(withStatus(HttpStatus.NOT_FOUND));

        assertThatThrownBy(() -> client(3, 10).fetchPlaceDetails("abc"))
                .isInstanceOf(PlaceApiException.class)
                .isNotInstanceOf(ExternalApiUnavailableException.class);
        server.verify(); // 1번만 호출
    }

    @Test
    void 요청_한도_429는_재시도하지_않고_503_예외로_바꾼다() {
        server.expect(once(), requestTo(URL)).andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS));

        assertThatThrownBy(() -> client(3, 10).fetchPlaceDetails("abc"))
                .isInstanceOf(ExternalApiUnavailableException.class);
        server.verify();
    }

    @Test
    void 실패가_쌓이면_서킷이_열려_외부_호출_없이_바로_실패한다() {
        GoogleApiProperties p = props(1, 2); // 재시도 없음, 2번 실패하면 판단
        ResilientCaller caller = ResilientCaller.of("googlePlaces", p);
        GooglePlacesClient client = client(caller, p);
        server.expect(times(2), requestTo(URL)).andRespond(withServerError());

        assertThatThrownBy(() -> client.fetchPlaceDetails("abc")).isInstanceOf(ExternalApiUnavailableException.class);
        assertThatThrownBy(() -> client.fetchPlaceDetails("abc")).isInstanceOf(ExternalApiUnavailableException.class);
        assertThat(caller.circuitState()).isEqualTo(CircuitBreaker.State.OPEN);

        // 세 번째 호출은 서버에 가지 않습니다 (expect가 2번뿐이라 가면 테스트 실패).
        assertThatThrownBy(() -> client.fetchPlaceDetails("abc"))
                .isInstanceOf(ExternalApiUnavailableException.class)
                .hasMessageContaining("차단");
        server.verify();
    }

    @Test
    void placeId는_경로로_인코딩되어_다른_경로를_만들지_못한다() {
        server.expect(once(), requestTo(BASE + "/v1/places/..%2Fadmin?languageCode=ko"))
                .andRespond(withSuccess(BODY, MediaType.APPLICATION_JSON));

        client(1, 10).fetchPlaceDetails("../admin");
        server.verify();
    }
}
