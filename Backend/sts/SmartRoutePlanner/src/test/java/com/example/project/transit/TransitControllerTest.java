package com.example.project.transit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.example.project.global.GlobalExceptionHandler;
import com.example.project.global.exception.ExternalApiUnavailableException;
import com.example.project.member.domain.TravelUser;

import io.github.bucket4j.TimeMeter;

class TransitControllerTest {

    static final String LEG = "{\"from\":{\"lat\":35.6812,\"lng\":139.7671},\"to\":{\"lat\":35.1027,\"lng\":138.8597},\"departAt\":\"2026-12-28T09:30\"}";

    static class ManualTime implements TimeMeter {
        long nanos;

        void advance(Duration d) {
            nanos += d.toNanos();
        }

        @Override
        public long currentTimeNanos() {
            return nanos;
        }

        @Override
        public boolean isWallClockBased() {
            return false;
        }
    }

    final ManualTime time = new ManualTime();
    final TransitousClient client = mock(TransitousClient.class);

    @BeforeEach
    void login() {
        TravelUser user = TravelUser.builder().id(7).email("user@example.com").build();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities()));
    }

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    private MockMvc mvc(String contact) {
        TransitProperties properties = new TransitProperties(contact, null, null, null, null);
        TransitService service = new TransitService(properties, client, new TransitRateLimiter(properties, time));
        return MockMvcBuilders.standaloneSetup(new TransitController(service))
                .setControllerAdvice(new GlobalExceptionHandler())
                .setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver())
                .build();
    }

    private static ResultActions ask(MockMvc mvc, String body) throws Exception {
        return mvc.perform(post("/api/transit/leg").contentType(MediaType.APPLICATION_JSON).content(body));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "  "})
    @DisplayName("연락처가 비어 있으면 꺼져 있고, 몇 번을 물어도 밖으로 요청을 보내지 않는다")
    void offWithoutContact(String contact) throws Exception {
        MockMvc mvc = mvc(contact);
        mvc.perform(get("/api/transit")).andExpect(status().isOk()).andExpect(content().json("{\"enabled\":false}", true));
        for (int i = 0; i < 11; i++) {
            ask(mvc, LEG).andExpect(status().isOk()).andExpect(content().json("{\"status\":\"off\"}", true));
        }
        verifyNoInteractions(client);
    }

    @Test
    @DisplayName("찾은 시간과 결과 없음을 구분해 답한다")
    void foundAndNone() throws Exception {
        MockMvc mvc = mvc("trip@example.invalid");
        mvc.perform(get("/api/transit")).andExpect(content().json("{\"enabled\":true}", true));
        when(client.plan(any())).thenReturn(TransitLegResponse.found(59, 1, List.of("こだま 713")), TransitLegResponse.none());

        ask(mvc, LEG).andExpect(status().isOk()).andExpect(content().json(
                "{\"status\":\"found\",\"min\":59,\"transfers\":1,\"lines\":[\"こだま 713\"],\"source\":\"transitous\"}", true));
        ask(mvc, LEG).andExpect(status().isOk()).andExpect(content().json("{\"status\":\"none\"}", true));
    }

    @Test
    @DisplayName("조회에 실패하면 503이다")
    void upstreamFailure() throws Exception {
        when(client.plan(any())).thenThrow(new ExternalApiUnavailableException("전철 시간을 조회하지 못했습니다.", null));
        ask(mvc("trip@example.invalid"), LEG).andExpect(status().isServiceUnavailable());
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "{\"from\":{\"lat\":91,\"lng\":0},\"to\":{\"lat\":0,\"lng\":0},\"departAt\":\"2026-12-28T09:30\"}",
            "{\"from\":{\"lat\":35,\"lng\":139},\"to\":{\"lat\":35},\"departAt\":\"2026-12-28T09:30\"}",
            "{\"from\":{\"lat\":35,\"lng\":139},\"to\":{\"lat\":35,\"lng\":139},\"departAt\":\"내일\"}",
            "{\"from\":{\"lat\":35,\"lng\":139},\"to\":{\"lat\":35,\"lng\":139}}"})
    @DisplayName("좌표나 출발 시각이 잘못되면 400이고 밖으로 요청을 보내지 않는다")
    void invalidRequest(String body) throws Exception {
        ask(mvc("trip@example.invalid"), body).andExpect(status().isBadRequest());
        verifyNoInteractions(client);
    }

    @Test
    @DisplayName("한 회원이 1분에 10건을 넘으면 429와 다시 할 수 있는 시각을 준다")
    void perMinute() throws Exception {
        when(client.plan(any())).thenReturn(TransitLegResponse.none());
        MockMvc mvc = mvc("trip@example.invalid");
        for (int i = 0; i < 10; i++) {
            ask(mvc, LEG).andExpect(status().isOk());
        }
        ask(mvc, LEG).andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After", "7"))
                .andExpect(jsonPath("$.code").value("TRANSIT_RATE_LIMITED"));
        verify(client, times(10)).plan(any());
    }

    @Test
    @DisplayName("한 회원은 하루 100건, 서버 전체는 어느 24시간에도 600건을 넘지 않는다")
    void perDay() {
        TransitRateLimiter limiter = new TransitRateLimiter(new TransitProperties("x", null, null, null, null), time);
        for (int i = 0; i < 100; i++) {
            limiter.consume(1);
            time.advance(Duration.ofSeconds(6));
        }
        assertThatThrownBy(() -> limiter.consume(1)).isInstanceOf(TransitRateLimitedException.class);
        for (int user = 2; user <= 6; user++) {
            for (int i = 0; i < 100; i++) {
                limiter.consume(user);
                time.advance(Duration.ofSeconds(6));
            }
        }
        // 600건을 1시간 동안 썼다. 첫 요청에서 24시간이 지나야 한 건씩 다시 열린다.
        assertThatThrownBy(() -> limiter.consume(7)).isInstanceOfSatisfying(TransitRateLimitedException.class,
                e -> assertThat(e.getRetryAfterSeconds()).isBetween(82_800L, 82_801L));
        time.advance(Duration.ofHours(23));
        assertThatCode(() -> limiter.consume(7)).doesNotThrowAnyException();
        assertThatThrownBy(() -> limiter.consume(7)).isInstanceOf(TransitRateLimitedException.class);
    }
}
