package com.example.project.ai;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.example.project.ai.controller.AiGenerationController;
import com.example.project.ai.controller.AiGenerationExceptionHandler;
import com.example.project.ai.domain.AiGenerationJob;
import com.example.project.ai.exception.AiGenerationBusyException;
import com.example.project.ai.exception.AiJobNotFoundException;
import com.example.project.ai.service.AiGenerationJobService;
import com.example.project.ai.service.AiGenerationJobService.SubmitResult;
import com.example.project.member.domain.TravelUser;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;

class AiGenerationControllerTest {

    AiGenerationJobService service = mock(AiGenerationJobService.class);
    MockMvc mvc;
    ObjectMapper objectMapper = new ObjectMapper().registerModule(new JavaTimeModule());

    static final String BODY = "{\"destination\":[\"서울\"],\"days\":2,\"tags\":[\"맛집\"]}";

    @BeforeEach
    void setUp() {
        TravelUser user = TravelUser.builder().id(7).email("user@example.com").build();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities()));
        mvc = MockMvcBuilders
                .standaloneSetup(new AiGenerationController(service, objectMapper, AiGenerationProperties.defaults()))
                .setControllerAdvice(new AiGenerationExceptionHandler())
                .setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver())
                .setMessageConverters(new MappingJackson2HttpMessageConverter(objectMapper))
                .build();
    }

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    private static AiGenerationJob pendingJob() {
        return AiGenerationJob.create(7, "h", BODY, Instant.parse("2026-12-12T00:00:00Z"));
    }

    @Test
    @DisplayName("등록하면 202와 작업 주소를 돌려주고, 로그인한 사용자 ID로 등록한다")
    void submitReturnsAccepted() throws Exception {
        AiGenerationJob job = pendingJob();
        when(service.submit(eq(7), any())).thenReturn(new SubmitResult(job, false));

        mvc.perform(post("/api/ai/generations").contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isAccepted())
                .andExpect(header().string("Location", "/api/ai/generations/" + job.getId()))
                .andExpect(jsonPath("$.jobId").value(job.getId()))
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andExpect(jsonPath("$.deduplicated").value(false))
                .andExpect(jsonPath("$.pollAfterMs").value(2000))
                .andExpect(jsonPath("$.result").doesNotExist());
    }

    @Test
    @DisplayName("기간이 0일이거나 지역이 없으면 400이고 AI를 부르지 않는다")
    void invalidRequest() throws Exception {
        mvc.perform(post("/api/ai/generations").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"destination\":[],\"days\":0}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
        verify(service, never()).submit(any(), any());
    }

    @Test
    @DisplayName("대기열이 가득 차면 503과 Retry-After")
    void busy() throws Exception {
        when(service.submit(eq(7), any())).thenThrow(new AiGenerationBusyException());

        mvc.perform(post("/api/ai/generations").contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Retry-After", "10"))
                .andExpect(jsonPath("$.code").value("AI_GENERATION_BUSY"));
    }

    @Test
    @DisplayName("끝난 작업을 조회하면 FastAPI 결과를 그대로 돌려주고 조회 간격은 빠진다")
    void getDone() throws Exception {
        AiGenerationJob job = pendingJob();
        job.markRunning(Instant.parse("2026-12-12T00:00:01Z"));
        job.markDone("{\"optimized_places\":[{\"name\":\"경복궁\"}]}", Instant.parse("2026-12-12T00:00:09Z"));
        when(service.get(7, job.getId())).thenReturn(job);

        mvc.perform(get("/api/ai/generations/" + job.getId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("DONE"))
                .andExpect(jsonPath("$.result.optimized_places[0].name").value("경복궁"))
                .andExpect(jsonPath("$.pollAfterMs").doesNotExist());
    }

    @Test
    @DisplayName("실패한 작업은 코드와 짧은 문구만 보인다")
    void getFailed() throws Exception {
        AiGenerationJob job = pendingJob();
        job.markFailed("AI_SERVER_TIMEOUT", "AI 서버 응답이 너무 늦습니다.", Instant.parse("2026-12-12T00:01:30Z"));
        when(service.get(7, job.getId())).thenReturn(job);

        mvc.perform(get("/api/ai/generations/" + job.getId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FAILED"))
                .andExpect(jsonPath("$.error.code").value("AI_SERVER_TIMEOUT"));
    }

    @Test
    @DisplayName("없거나 남의 작업이면 404")
    void notFound() throws Exception {
        when(service.get(7, "x")).thenThrow(new AiJobNotFoundException());

        mvc.perform(get("/api/ai/generations/x"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("AI_JOB_NOT_FOUND"));
    }
}
