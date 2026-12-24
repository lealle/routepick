package com.example.project.ai.domain;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Lob;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import jakarta.persistence.Version;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * AI 일정 생성 작업 한 건.
 *
 * <p>{@code activeKey}는 "같은 사용자 + 같은 조건"으로 진행 중인 작업이 하나뿐이도록 하는 열입니다.
 * 진행 중(PENDING·RUNNING)일 때만 값이 있고 끝나면 null이 되므로, 유니크 제약이 진행 중 작업에만 걸립니다.
 * (Oracle·H2·MySQL 모두 유니크 열에 NULL 여러 개를 허용합니다.)
 */
@Entity
@Table(name = "ai_generation_job",
        uniqueConstraints = @UniqueConstraint(name = "uk_ai_job_active_key", columnNames = "active_key"),
        indexes = @Index(name = "idx_ai_job_user_created", columnList = "user_id, created_at"))
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class AiGenerationJob {

    @Id
    @Column(length = 36)
    private String id;

    @Column(name = "user_id", nullable = false)
    private Integer userId;

    @Column(name = "request_hash", nullable = false, length = 64)
    private String requestHash;

    @Lob
    @Column(name = "request_json", nullable = false)
    private String requestJson;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private AiJobStatus status;

    @Column(name = "active_key", length = 80)
    private String activeKey;

    @Lob
    @Column(name = "result_json")
    private String resultJson;

    @Column(name = "error_code", length = 40)
    private String errorCode;

    @Column(name = "error_message", length = 200)
    private String errorMessage;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "started_at")
    private Instant startedAt;

    @Column(name = "finished_at")
    private Instant finishedAt;

    @Version
    private Long version;

    public static AiGenerationJob create(Integer userId, String requestHash, String requestJson, Instant now) {
        AiGenerationJob job = new AiGenerationJob();
        job.id = UUID.randomUUID().toString();
        job.userId = userId;
        job.requestHash = requestHash;
        job.requestJson = requestJson;
        job.status = AiJobStatus.PENDING;
        job.activeKey = activeKeyOf(userId, requestHash);
        job.createdAt = now;
        return job;
    }

    public static String activeKeyOf(Integer userId, String requestHash) {
        return userId + ":" + requestHash;
    }

    /** PENDING일 때만 RUNNING으로 바뀝니다. 이미 끝났거나 실행 중이면 false. */
    public boolean markRunning(Instant now) {
        if (status != AiJobStatus.PENDING) {
            return false;
        }
        status = AiJobStatus.RUNNING;
        startedAt = now;
        return true;
    }

    public boolean markDone(String resultJson, Instant now) {
        if (!status.isActive()) {
            return false;
        }
        this.status = AiJobStatus.DONE;
        this.resultJson = resultJson;
        finish(now);
        return true;
    }

    public boolean markFailed(String errorCode, String errorMessage, Instant now) {
        if (!status.isActive()) {
            return false;
        }
        this.status = AiJobStatus.FAILED;
        this.errorCode = errorCode;
        this.errorMessage = errorMessage;
        finish(now);
        return true;
    }

    /**
     * 서버가 재시작되는 등으로 끝나지 못한 작업은 일정 시간이 지나면 실패로 봅니다.
     * 기다린 시간과 만드는 시간은 따로 잽니다. 요청이 몰려 늦게 시작한 작업도 만들 시간은 똑같이 받습니다.
     */
    public boolean isStale(Instant now, Duration staleAfter) {
        return status.isActive() && (startedAt == null ? createdAt : startedAt).plus(staleAfter).isBefore(now);
    }

    private void finish(Instant now) {
        this.finishedAt = now;
        this.activeKey = null;
    }
}
