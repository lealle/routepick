package com.example.project.ai.exception;

/** 사용자별 횟수 제한 초과. 429 + Retry-After로 응답합니다. */
public class AiRateLimitedException extends RuntimeException {

    private final long retryAfterSeconds;

    public AiRateLimitedException(long retryAfterSeconds) {
        super("요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public long getRetryAfterSeconds() {
        return retryAfterSeconds;
    }
}
