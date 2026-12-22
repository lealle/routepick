package com.example.project.global.controller;

import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.ExpectedCount;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.client.match.MockRestRequestMatchers;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.client.RestTemplate;

import com.example.project.global.GlobalExceptionHandler;
import com.example.project.global.external.GoogleApiProperties;
import com.example.project.global.external.ResilientCaller;

/**
 * /api/maps/route-steps 입력 검증. Google Routes 호출은 MockRestServiceServer 로 가로채
 * 실제 외부 호출은 일어나지 않습니다.
 */
class MapsProxyControllerValidationTest {

    private static final String ROUTES_URL = "http://routes.test/directions/v2:computeRoutes";

    private MockRestServiceServer google;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        RestTemplate restTemplate = new RestTemplate();
        google = MockRestServiceServer.bindTo(restTemplate).build();

        GoogleApiProperties props = new GoogleApiProperties(
                "http://places.test", "http://routes.test",
                Duration.ofSeconds(1), Duration.ofSeconds(1),
                new GoogleApiProperties.Retry(1, Duration.ofMillis(1)),
                new GoogleApiProperties.CircuitBreaker(50, 20, 10, Duration.ofSeconds(30)));
        ResilientCaller caller = ResilientCaller.of("googleRoutesTest", props);

        MapsProxyController controller = new MapsProxyController("test-key", restTemplate, caller, props);
        mvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    private void expectNoGoogleCall() {
        google.expect(ExpectedCount.never(), requestTo(ROUTES_URL));
    }

    @Test
    void origin_이_없으면_400이고_Google_을_부르지_않는다() throws Exception {
        expectNoGoogleCall();
        mvc.perform(post("/api/maps/route-steps").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"destination\":{\"lat\":37.5,\"lng\":127.0}}"))
                .andExpect(status().isBadRequest());
        google.verify();
    }

    @Test
    void 위도가_범위_밖이면_400() throws Exception {
        expectNoGoogleCall();
        mvc.perform(post("/api/maps/route-steps").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"origin\":{\"lat\":91,\"lng\":127.0},\"destination\":{\"lat\":37.5,\"lng\":127.0}}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
        google.verify();
    }

    @Test
    void 경도가_범위_밖이면_400() throws Exception {
        expectNoGoogleCall();
        mvc.perform(post("/api/maps/route-steps").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"origin\":{\"lat\":37.5,\"lng\":181},\"destination\":{\"lat\":37.5,\"lng\":127.0}}"))
                .andExpect(status().isBadRequest());
        google.verify();
    }

    @Test
    void 좌표_lat_이_빠지면_400() throws Exception {
        expectNoGoogleCall();
        mvc.perform(post("/api/maps/route-steps").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"origin\":{\"lng\":127.0},\"destination\":{\"lat\":37.5,\"lng\":127.0}}"))
                .andExpect(status().isBadRequest());
        google.verify();
    }

    @Test
    void 허용되지_않은_travelMode_는_400() throws Exception {
        expectNoGoogleCall();
        mvc.perform(post("/api/maps/route-steps").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"origin\":{\"lat\":37.5,\"lng\":127.0},\"destination\":{\"lat\":37.6,\"lng\":127.1},"
                                + "\"travelMode\":\"FLY\"}"))
                .andExpect(status().isBadRequest());
        google.verify();
    }

    @Test
    void 형식이_틀린_languageCode_는_400() throws Exception {
        expectNoGoogleCall();
        mvc.perform(post("/api/maps/route-steps").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"origin\":{\"lat\":37.5,\"lng\":127.0},\"destination\":{\"lat\":37.6,\"lng\":127.1},"
                                + "\"languageCode\":\"korean; drop\"}"))
                .andExpect(status().isBadRequest());
        google.verify();
    }

    @Test
    void 정상_요청은_Google_Routes_로_변환해_보내고_200() throws Exception {
        google.expect(requestTo(ROUTES_URL))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("X-Goog-Api-Key", "test-key"))
                .andExpect(MockRestRequestMatchers.jsonPath("$.origin.location.latLng.latitude").value(37.5))
                .andExpect(MockRestRequestMatchers.jsonPath("$.origin.location.latLng.longitude").value(127.0))
                .andExpect(MockRestRequestMatchers.jsonPath("$.destination.location.latLng.latitude").value(37.6))
                .andExpect(MockRestRequestMatchers.jsonPath("$.destination.location.latLng.longitude").value(127.1))
                .andExpect(MockRestRequestMatchers.jsonPath("$.travelMode").value("WALK"))
                .andExpect(MockRestRequestMatchers.jsonPath("$.languageCode").value("ko-KR"))
                .andRespond(withSuccess("{\"routes\":[]}", MediaType.APPLICATION_JSON));

        // 프론트(RoutesStepsPolyline.jsx)가 보내려는 모양 그대로
        mvc.perform(post("/api/maps/route-steps").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"origin\":{\"lat\":37.5,\"lng\":127.0},\"destination\":{\"lat\":37.6,\"lng\":127.1},"
                                + "\"travelMode\":\"WALK\",\"languageCode\":\"ko-KR\"}"))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"routes\":[]}"));
        google.verify();
    }

    @Test
    void travelMode_와_languageCode_를_빼면_기본값_WALK_ko_KR() throws Exception {
        google.expect(requestTo(ROUTES_URL))
                .andExpect(MockRestRequestMatchers.jsonPath("$.travelMode").value("WALK"))
                .andExpect(MockRestRequestMatchers.jsonPath("$.languageCode").value("ko-KR"))
                .andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));

        mvc.perform(post("/api/maps/route-steps").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"origin\":{\"lat\":37.5,\"lng\":127.0},\"destination\":{\"lat\":37.6,\"lng\":127.1}}"))
                .andExpect(status().isOk());
        google.verify();
    }

    @Test
    void 다른_허용_travelMode_와_언어코드도_통과한다() throws Exception {
        google.expect(requestTo(ROUTES_URL))
                .andExpect(MockRestRequestMatchers.jsonPath("$.travelMode").value("TRANSIT"))
                .andExpect(MockRestRequestMatchers.jsonPath("$.languageCode").value("en"))
                .andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));

        mvc.perform(post("/api/maps/route-steps").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"origin\":{\"lat\":-90,\"lng\":-180},\"destination\":{\"lat\":90,\"lng\":180},"
                                + "\"travelMode\":\"TRANSIT\",\"languageCode\":\"en\"}"))
                .andExpect(status().isOk());
        google.verify();
    }
}
