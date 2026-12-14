package com.example.project.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.core.task.SyncTaskExecutor;

import com.example.project.ai.domain.AiGenerationJob;
import com.example.project.ai.dto.AiGenerationRequest;
import com.example.project.ai.exception.AiRateLimitedException;
import com.example.project.ai.ratelimit.AiRateLimiter;
import com.example.project.ai.ratelimit.AiRateLimiter.Kind;
import com.example.project.ai.repository.AiGenerationJobRepository;
import com.example.project.ai.service.AiGenerationJobService;
import com.example.project.ai.service.AiGenerationRunner;
import com.fasterxml.jackson.databind.ObjectMapper;

/** 횟수 제한이 "새 작업을 만들 때만" 차감되는지 확인합니다. */
class AiGenerationRateLimitTest {

    final AiGenerationJobRepository jobs = mock(AiGenerationJobRepository.class);
    final AiGenerationRunner runner = mock(AiGenerationRunner.class);
    final AiRateLimiter limiter = mock(AiRateLimiter.class);
    final Clock clock = Clock.fixed(Instant.parse("2026-12-12T00:00:00Z"), ZoneOffset.UTC);
    final AiGenerationJobService service = new AiGenerationJobService(jobs, runner, limiter, new SyncTaskExecutor(),
            new ObjectMapper(), clock, AiGenerationProperties.defaults());
    final AiGenerationRequest request = new AiGenerationRequest(List.of("서울"), 2, List.of());

    @Test
    @DisplayName("진행 중인 같은 작업을 돌려받을 때는 횟수를 차감하지 않는다")
    void dedupDoesNotConsume() {
        AiGenerationJob running = AiGenerationJob.create(1, "h", "{}", clock.instant());
        when(jobs.findByActiveKey(anyString())).thenReturn(Optional.of(running));

        assertThat(service.submit(1, request).deduplicated()).isTrue();
        verify(limiter, never()).consume(any(), any());
    }

    @Test
    @DisplayName("새 작업은 저장하기 전에 차감하고, 초과면 저장하지 않는다")
    void consumesBeforeSave() {
        when(jobs.findByActiveKey(anyString())).thenReturn(Optional.empty());
        when(jobs.saveAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));

        service.submit(1, request);
        InOrder order = inOrder(limiter, jobs);
        order.verify(limiter).consume(1, Kind.GENERATE);
        order.verify(jobs).saveAndFlush(any());

        doThrow(new AiRateLimitedException(30)).when(limiter).consume(2, Kind.GENERATE);
        assertThatThrownBy(() -> service.submit(2, request)).isInstanceOf(AiRateLimitedException.class);
        verify(jobs, org.mockito.Mockito.times(1)).saveAndFlush(any());
    }
}
