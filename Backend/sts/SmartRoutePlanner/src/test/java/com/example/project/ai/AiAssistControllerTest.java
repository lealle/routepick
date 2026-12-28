package com.example.project.ai;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Collections;
import java.util.stream.Stream;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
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

    @Test
    @DisplayName("체류 시간 추천은 정리한 name과 types만 AI 서버로 한 번 넘기고 minutes만 돌려준다")
    void forwardsStayAllowedFieldsOnly() throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        when(client.post(eq("/stay"), any())).thenReturn(mapper.readTree("{\"minutes\":90,\"detail\":\"x\"}"));

        mvc.perform(stay("{\"name\":\"  오사카성 \",\"types\":[\"museum\"],\"memo\":\"비공개\",\"lat\":1}"))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"minutes\":90}", true));

        verify(client, times(1)).post("/stay",
                mapper.readTree("{\"name\":\"오사카성\",\"types\":[\"museum\"]}"));
        verifyNoMoreInteractions(client);
        verify(limiter, times(1)).consume(7, Kind.ASSIST);
    }

    @ParameterizedTest
    @ValueSource(strings = {"null", "5", "480"})
    @DisplayName("체류 시간은 5~480 정수나 추천 불가(null)를 그대로 돌려준다")
    void stayMinutes(String minutes) throws Exception {
        String json = "{\"minutes\":" + minutes + "}";
        when(client.post(eq("/stay"), any())).thenReturn(new ObjectMapper().readTree(json));

        mvc.perform(stay("{\"name\":\"a\",\"types\":[]}"))
                .andExpect(status().isOk())
                .andExpect(content().json(json, true));
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "{\"minutes\":4}", "{\"minutes\":481}", "{\"minutes\":90.5}", "{\"minutes\":\"90\"}",
            "{\"minutes\":true}", "{\"minutes\":99999999999}"})
    @DisplayName("AI 서버가 계약과 다른 체류 시간을 주면 502")
    void stayBadResponse(String json) throws Exception {
        when(client.post(eq("/stay"), any())).thenReturn(new ObjectMapper().readTree(json));

        mvc.perform(stay("{\"name\":\"a\",\"types\":[]}"))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.code").value("AI_BAD_RESPONSE"));
    }

    static Stream<String> invalidStayBodies() {
        return Stream.of("[]", "{\"types\":[]}", "{\"name\":null,\"types\":[]}", "{\"name\":3,\"types\":[]}",
                "{\"name\":\"  \",\"types\":[]}", "{\"name\":\"" + "가".repeat(101) + "\",\"types\":[]}",
                "{\"name\":\"a\"}", "{\"name\":\"a\",\"types\":null}", "{\"name\":\"a\",\"types\":\"museum\"}",
                "{\"name\":\"a\",\"types\":[1]}", "{\"name\":\"a\",\"types\":[\"\"]}",
                "{\"name\":\"a\",\"types\":[\"Museum\"]}", "{\"name\":\"a\",\"types\":[\"art museum\"]}",
                "{\"name\":\"a\",\"types\":[\"museum\\n\"]}", "{\"name\":\"a\",\"types\":[\"" + "a".repeat(51) + "\"]}",
                "{\"name\":\"a\",\"types\":[" + "\"a\",".repeat(8) + "\"a\"]}");
    }

    @ParameterizedTest
    @MethodSource("invalidStayBodies")
    @DisplayName("체류 시간 입력이 잘못되면 400이고 횟수 차감과 AI 호출이 없다")
    void invalidStay(String body) throws Exception {
        mvc.perform(stay(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
        verifyNoInteractions(client, limiter);
    }

    @Test
    @DisplayName("체류 시간 입력의 최대 길이와 개수는 받는다. 이름은 글자 수로 센다")
    void stayUpperBounds() throws Exception {
        when(client.post(eq("/stay"), any())).thenReturn(new ObjectMapper().readTree("{\"minutes\":60}"));
        String type = "\"" + "a_1".repeat(16) + "zz\"";

        mvc.perform(stay("{\"name\":\" " + "🏯".repeat(100) + " \",\"types\":["
                        + String.join(",", Collections.nCopies(8, type)) + "]}"))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("체류 시간 추천도 ASSIST 횟수를 넘으면 429이고 AI 서버를 부르지 않는다")
    void stayRateLimited() throws Exception {
        doThrow(new AiRateLimitedException(42)).when(limiter).consume(7, Kind.ASSIST);

        mvc.perform(stay("{\"name\":\"a\",\"types\":[]}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "42"));
        verifyNoInteractions(client);
    }

    private static MockHttpServletRequestBuilder stay(String body) {
        return post("/api/ai/stay").contentType(MediaType.APPLICATION_JSON).content(body);
    }
}
