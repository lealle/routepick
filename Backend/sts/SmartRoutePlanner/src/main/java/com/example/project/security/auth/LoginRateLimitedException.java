package com.example.project.security.auth;

/** 비밀번호를 너무 자주 틀림. 429 + Retry-After로 응답합니다. */
public class LoginRateLimitedException extends RuntimeException {

    private final long retryAfterSeconds;

    LoginRateLimitedException(long retryAfterSeconds) {
        super("로그인을 여러 번 틀렸습니다. 잠시 후 다시 시도해 주세요.");
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public long getRetryAfterSeconds() {
        return retryAfterSeconds;
    }
}
