package com.example.project.ai;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.example.project.ai.client.AiServerClient;
import com.example.project.ai.controller.AiAssistController;
import com.example.project.ai.controller.AiGenerationExceptionHandler;
import com.example.project.ai.exception.AiRateLimitedException;
import com.example.project.ai.exception.AiServerException;
import com.example.project.ai.ratelimit.AiRateLimiter;
import com.example.project.ai.ratelimit.AiRateLimiter.Kind;
import com.example.project.member.domain.TravelUser;
import com.fasterxml.jackson.databind.ObjectMapper;

class AiAssistControllerTest {

    AiServerClient client = mock(AiServerClient.class);
    AiRateLimiter limiter = mock(AiRateLimiter.class);
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        TravelUser user = TravelUser.builder().id(7).email("user@example.com").build();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities()));
        mvc = MockMvcBuilders.standaloneSetup(new AiAssistController(client, limiter))
                .setControllerAdvice(new AiGenerationExceptionHandler())
                .setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver())
                .build();
    }

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("재최적화 요청을 AI 서버로 넘기고 응답을 그대로 돌려준다")
    void forwardsOptimize() throws Exception {
        when(client.post(eq("/optimize"), any())).thenReturn(new ObjectMapper().readTree("{\"optimized_places\":[[]]}"));

        mvc.perform(post("/api/ai/optimize").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"places\":[{\"name\":\"a\"}],\"days\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.optimized_places").isArray());
        verify(limiter).consume(7, Kind.ASSIST);
    }

    @Test
    @DisplayName("장소가 100개를 넘으면 400이고 AI 서버를 부르지 않는다")
    void tooManyPlaces() throws Exception {
        StringBuilder places = new StringBuilder("[");
        for (int i = 0; i < 101; i++) {
            places.append(i == 0 ? "" : ",").append("{\"name\":\"p").append(i).append("\"}");
        }
        mvc.perform(post("/api/ai/nearby").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"places\":[" + places + "]]}"))
                .andExpect(status().isBadRequest());
        verify(client, never()).post(any(), any());
        verify(limiter, never()).consume(any(), any());
    }

    @Test
    @DisplayName("횟수를 넘으면 429와 Retry-After")
    void rateLimited() throws Exception {
        doThrow(new AiRateLimitedException(42)).when(limiter).consume(7, Kind.ASSIST);

        mvc.perform(post("/api/ai/optimize").contentType(MediaType.APPLICATION_JSON).content("{\"places\":[]}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "42"))
                .andExpect(jsonPath("$.code").value("AI_RATE_LIMITED"));
        verify(client, never()).post(any(), any());
    }

    @Test
    @DisplayName("AI 서버가 늦으면 504, 실패하면 502이고 상세 내용은 없다")
    void upstreamErrors() throws Exception {
        when(client.post(eq("/optimize"), any()))
                .thenThrow(new AiServerException("AI_SERVER_TIMEOUT", "AI 서버 응답이 너무 늦습니다.", null));
        mvc.perform(post("/api/ai/optimize").contentType(MediaType.APPLICATION_JSON).content("{\"places\":[]}"))
                .andExpect(status().isGatewayTimeout());

        when(client.post(eq("/nearby"), any()))
                .thenThrow(new AiServerException("AI_SERVER_ERROR", "AI 서버가 일정을 만들지 못했습니다.", null));
        mvc.perform(post("/api/ai/nearby").contentType(MediaType.APPLICATION_JSON).content("{\"places\":[]}"))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.code").value("AI_SERVER_ERROR"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "11", "-1", "\"3\"", "\"abc\"", "2.5", "null", "true", "99999999999"})
    @DisplayName("재최적화 days가 1~10 정수가 아니면 400이고 AI 서버를 부르지 않는다")
    void invalidOptimizeDays(String days) throws Exception {
        mvc.perform(post("/api/ai/optimize").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"places\":[{\"name\":\"a\"}],\"days\":" + days + "}"))
                .andExpect(status().isBadRequest());
        verify(client, never()).post(any(), any());
        verify(limiter, never()).consume(any(), any());
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 10})
    @DisplayName("재최적화 days가 1~10이면 AI 서버로 넘긴다")
    void validOptimizeDays(int days) throws Exception {
        when(client.post(eq("/optimize"), any())).thenReturn(new ObjectMapper().readTree("{\"optimized_places\":[[]]}"));

        mvc.perform(post("/api/ai/optimize").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"places\":[{\"name\":\"a\"}],\"days\":" + days + "}"))
                .andExpect(status().isOk());
        verify(client).post(eq("/optimize"), any());
    }

    @Test
    @DisplayName("재최적화 days가 없으면 AI 서버 기본값에 맡기고 그대로 넘긴다")
    void optimizeWithoutDays() throws Exception {
        when(client.post(eq("/optimize"), any())).thenReturn(new ObjectMapper().readTree("{\"optimized_places\":[[]]}"));

        mvc.perform(post("/api/ai/optimize").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"places\":[{\"name\":\"a\"}]}"))
                .andExpect(status().isOk());
        verify(client).post(eq("/optimize"), any());
    }

    @Test
    @DisplayName("주변 검색은 days를 쓰지 않으므로 검사하지 않는다")
    void nearbyIgnoresDays() throws Exception {
        when(client.post(eq("/nearby"), any())).thenReturn(new ObjectMapper().readTree("{\"recommendations\":[]}"));

        mvc.perform(post("/api/ai/nearby").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"places\":[[]],\"days\":0}"))
                .andExpect(status().isOk());
    }
}
