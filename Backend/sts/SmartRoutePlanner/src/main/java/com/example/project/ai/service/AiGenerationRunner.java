package com.example.project.ai.service;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.List;
import java.util.function.Predicate;

import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.example.project.ai.AiGenerationProperties;
import com.example.project.ai.client.AiServerClient;
import com.example.project.ai.domain.AiGenerationJob;
import com.example.project.ai.dto.AiGenerationRequest;
import com.example.project.ai.exception.AiServerException;
import com.example.project.ai.repository.AiGenerationJobRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

import lombok.extern.slf4j.Slf4j;

/**
 * 작업 하나를 실제로 처리합니다(스레드 풀에서 실행).
 * 상태 변경은 짧은 트랜잭션으로 하고, AI 서버를 기다리는 동안에는 트랜잭션·DB 커넥션을 잡지 않습니다.
 */
@Slf4j
@Component
public class AiGenerationRunner {

    private final AiGenerationJobRepository jobs;
    private final AiServerClient client;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final AiGenerationProperties properties;

    public AiGenerationRunner(AiGenerationJobRepository jobs, AiServerClient client, ObjectMapper objectMapper,
            PlatformTransactionManager transactionManager, Clock aiGenerationClock, AiGenerationProperties properties) {
        this.jobs = jobs;
        this.client = client;
        this.objectMapper = objectMapper;
        this.tx = new TransactionTemplate(transactionManager);
        this.clock = aiGenerationClock;
        this.properties = properties;
    }

    public void run(String jobId) {
        AiGenerationJob started = update(jobId, job -> job.isStale(clock.instant(), properties.staleAfter())
                ? expire(job) : job.markRunning(clock.instant()));
        if (started == null || !started.getStatus().isActive()) {
            return; // 너무 오래 기다렸거나 다른 곳에서 이미 끝난 작업
        }
        try {
            AiGenerationRequest request = objectMapper.readValue(started.getRequestJson(), AiGenerationRequest.class);
            JsonNode result = client.generate(request);
            removePhotos(result);
            String json = objectMapper.writeValueAsString(result);
            if (json.getBytes(StandardCharsets.UTF_8).length > properties.maxResultBytes()) {
                fail(jobId, "AI_RESULT_TOO_LARGE", "생성된 일정이 너무 큽니다.");
                return;
            }
            if (update(jobId, job -> job.markDone(json, clock.instant())) == null) {
                log.info("AI 작업 결과가 늦게 도착해 버림 jobId={}", jobId);
            }
        } catch (AiServerException e) {
            fail(jobId, e.getCode(), e.getMessage());
        } catch (Exception e) {
            log.error("AI 작업 처리 중 오류 jobId={}", jobId, e);
            fail(jobId, "INTERNAL_ERROR", "일정 생성 중 오류가 발생했습니다.");
        }
    }

    /** Google 정책상 사진 이름과 작성자는 DB에 저장할 수 없습니다. 화면이 장소 ID로 새로 받습니다. */
    private static void removePhotos(JsonNode result) {
        for (JsonNode day : result.path("optimized_places")) {
            for (JsonNode place : day) {
                if (place instanceof ObjectNode fields) {
                    fields.remove(List.of("photo_reference", "photos"));
                }
            }
        }
    }

    void timeOut(String jobId) {
        update(jobId, this::expire);
    }

    private boolean expire(AiGenerationJob job) {
        return job.markFailed("TIMEOUT", "일정 생성이 제한 시간 안에 끝나지 않았습니다.", clock.instant());
    }

    public void fail(String jobId, String code, String message) {
        update(jobId, job -> job.markFailed(code, message, clock.instant()));
    }

    /** 상태를 바꾸고 저장합니다. 바꿀 수 없는 상태이거나 동시에 다른 곳에서 바꿨으면 null. */
    private AiGenerationJob update(String jobId, Predicate<AiGenerationJob> change) {
        try {
            return tx.execute(status -> jobs.findById(jobId)
                    .filter(change)
                    .map(jobs::saveAndFlush)
                    .orElse(null));
        } catch (ObjectOptimisticLockingFailureException e) {
            log.info("AI 작업 상태가 동시에 바뀌어 건너뜀 jobId={}", jobId);
            return null;
        }
    }
}
