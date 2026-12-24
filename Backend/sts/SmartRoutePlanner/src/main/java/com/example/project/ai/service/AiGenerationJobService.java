package com.example.project.ai.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.util.HexFormat;
import java.util.Optional;
import java.util.stream.Stream;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.task.TaskExecutor;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

import com.example.project.ai.AiGenerationConfig;
import com.example.project.ai.AiGenerationProperties;
import com.example.project.ai.domain.AiGenerationJob;
import com.example.project.ai.dto.AiGenerationRequest;
import com.example.project.ai.exception.AiGenerationBusyException;
import com.example.project.ai.exception.AiJobNotFoundException;
import com.example.project.ai.ratelimit.AiRateLimiter;
import com.example.project.ai.repository.AiGenerationJobRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;

import lombok.extern.slf4j.Slf4j;

/**
 * AI 일정 생성을 "작업"으로 받습니다. 요청은 바로 작업 ID를 돌려주고, 생성은 전용 스레드 풀에서 합니다.
 *
 * <p>같은 사용자가 같은 조건으로 다시 요청하면(새로고침, 버튼 연타) 진행 중인 작업 ID를 그대로 돌려줍니다.
 * 두 요청이 동시에 들어오면 뒤의 것이 기다렸다가 같은 작업을 받으므로 횟수도 한 번만 셉니다.
 * 서버가 여러 대여도 {@code active_key} 유니크 제약 덕분에 작업은 하나만 생깁니다.
 *
 * <p>이 클래스에는 트랜잭션을 걸지 않았습니다. 저장은 저장소 메서드 단위로 바로 커밋되므로,
 * 스레드 풀이 작업을 집었을 때 행이 이미 보입니다.
 */
@Slf4j
@Service
public class AiGenerationJobService {

    public record SubmitResult(AiGenerationJob job, boolean deduplicated) {
    }

    private final AiGenerationJobRepository jobs;
    private final AiGenerationRunner runner;
    private final AiRateLimiter rateLimiter;
    private final TaskExecutor executor;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final AiGenerationProperties properties;
    private final Object[] submitLocks = Stream.generate(Object::new).limit(64).toArray();

    public AiGenerationJobService(AiGenerationJobRepository jobs, AiGenerationRunner runner, AiRateLimiter rateLimiter,
            @Qualifier(AiGenerationConfig.EXECUTOR) TaskExecutor executor, ObjectMapper objectMapper,
            Clock aiGenerationClock, AiGenerationProperties properties) {
        this.jobs = jobs;
        this.runner = runner;
        this.rateLimiter = rateLimiter;
        this.executor = executor;
        this.objectMapper = objectMapper;
        this.clock = aiGenerationClock;
        this.properties = properties;
    }

    public SubmitResult submit(Integer userId, AiGenerationRequest request) {
        String requestJson = toJson(request.normalized());
        String hash = sha256(requestJson);
        String activeKey = AiGenerationJob.activeKeyOf(userId, hash);

        SubmitResult result;
        synchronized (submitLocks[Math.floorMod(activeKey.hashCode(), submitLocks.length)]) {
            result = findOrCreate(userId, hash, requestJson, activeKey);
        }
        if (result.deduplicated()) {
            return result;
        }

        String jobId = result.job().getId();
        try {
            executor.execute(() -> runner.run(jobId));
        } catch (TaskRejectedException e) {
            log.warn("AI 작업 대기열이 가득 차 거절 jobId={}", jobId);
            runner.fail(jobId, "BUSY", "요청이 많아 처리하지 못했습니다.");
            throw new AiGenerationBusyException();
        }
        return result;
    }

    private SubmitResult findOrCreate(Integer userId, String hash, String requestJson, String activeKey) {
        Optional<AiGenerationJob> running = findActive(activeKey);
        if (running.isPresent()) {
            return new SubmitResult(running.get(), true);
        }
        // 새 작업을 만들 때만 횟수를 차감합니다(새로고침·연타로 같은 작업을 돌려받는 건 세지 않음).
        rateLimiter.consume(userId, AiRateLimiter.Kind.GENERATE);
        try {
            return new SubmitResult(
                    jobs.saveAndFlush(AiGenerationJob.create(userId, hash, requestJson, clock.instant())), false);
        } catch (DataIntegrityViolationException e) {
            // 다른 서버가 같은 조건의 작업을 먼저 저장한 경우
            return jobs.findByActiveKey(activeKey)
                    .map(existing -> new SubmitResult(existing, true))
                    .orElseThrow(() -> e);
        }
    }

    public AiGenerationJob get(Integer userId, String jobId) {
        AiGenerationJob job = jobs.findByIdAndUserId(jobId, userId).orElseThrow(AiJobNotFoundException::new);
        if (job.isStale(clock.instant(), properties.staleAfter())) {
            expire(job);
            return jobs.findById(jobId).orElseThrow(AiJobNotFoundException::new);
        }
        return job;
    }

    /** 진행 중인 같은 작업을 찾습니다. 너무 오래된 작업은 시간 초과로 끝내고 없는 것으로 봅니다. */
    private Optional<AiGenerationJob> findActive(String activeKey) {
        Optional<AiGenerationJob> found = jobs.findByActiveKey(activeKey);
        if (found.isPresent() && found.get().isStale(clock.instant(), properties.staleAfter())) {
            expire(found.get());
            return Optional.empty();
        }
        return found;
    }

    private void expire(AiGenerationJob job) {
        runner.timeOut(job.getId());
    }

    private String toJson(AiGenerationRequest request) {
        try {
            return objectMapper.writeValueAsString(request);
        } catch (JsonProcessingException e) {
            throw new IllegalArgumentException("요청을 읽을 수 없습니다.", e);
        }
    }

    static String sha256(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
