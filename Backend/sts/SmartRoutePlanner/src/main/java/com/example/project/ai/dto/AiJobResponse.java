package com.example.project.ai.dto;

import java.time.Instant;

import com.example.project.ai.domain.AiGenerationJob;
import com.example.project.ai.domain.AiJobStatus;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;

/**
 * 작업 상태 응답. 프론트는 status가 DONE·FAILED가 될 때까지 pollAfterMs 간격으로 조회합니다.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record AiJobResponse(
        String jobId,
        AiJobStatus status,
        Boolean deduplicated,
        JsonNode result,
        Error error,
        Instant createdAt,
        Instant finishedAt,
        Long pollAfterMs) {

    public record Error(String code, String message) {
    }

    public static AiJobResponse of(AiGenerationJob job, JsonNode result, Boolean deduplicated, long pollAfterMs) {
        Error error = job.getErrorCode() == null ? null : new Error(job.getErrorCode(), job.getErrorMessage());
        Long poll = job.getStatus().isActive() ? pollAfterMs : null;
        return new AiJobResponse(job.getId(), job.getStatus(), deduplicated, result, error,
                job.getCreatedAt(), job.getFinishedAt(), poll);
    }
}
