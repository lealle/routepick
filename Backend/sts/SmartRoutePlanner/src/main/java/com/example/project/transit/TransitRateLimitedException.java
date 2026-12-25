package com.example.project.transit;

/** 전철 시간 조회 횟수 초과. 429 + Retry-After로 응답합니다. */
class TransitRateLimitedException extends RuntimeException {

    private final long retryAfterSeconds;

    TransitRateLimitedException(long retryAfterSeconds) {
        super("전철 시간 조회가 너무 많습니다. 잠시 후 다시 시도해 주세요.");
        this.retryAfterSeconds = retryAfterSeconds;
    }

    long getRetryAfterSeconds() {
        return retryAfterSeconds;
    }
}
