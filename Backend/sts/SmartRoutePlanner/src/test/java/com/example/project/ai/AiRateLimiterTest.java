package com.example.project.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.example.project.ai.exception.AiRateLimitedException;
import com.example.project.ai.ratelimit.AiRateLimiter;
import com.example.project.ai.ratelimit.AiRateLimiter.Kind;

import io.github.bucket4j.TimeMeter;

class AiRateLimiterTest {

    static class ManualTime implements TimeMeter {
        long nanos;

        void advance(Duration d) {
            nanos += d.toNanos();
        }

        @Override
        public long currentTimeNanos() {
            return nanos;
        }

        @Override
        public boolean isWallClockBased() {
            return false;
        }
    }

    final ManualTime time = new ManualTime();
    final AiRateLimiter limiter = new AiRateLimiter(AiGenerationProperties.defaults(), time);

    @Test
    @DisplayName("일정 생성은 1분에 3번까지, 네 번째는 429용 예외와 다시 시도할 초를 준다")
    void perMinute() {
        for (int i = 0; i < 3; i++) {
            limiter.consume(1, Kind.GENERATE);
        }
        assertThatThrownBy(() -> limiter.consume(1, Kind.GENERATE))
                .isInstanceOfSatisfying(AiRateLimitedException.class,
                        e -> assertThat(e.getRetryAfterSeconds()).isBetween(1L, 21L));

        time.advance(Duration.ofSeconds(21)); // 20초마다 1개씩 다시 참(greedy)
        assertThatCode(() -> limiter.consume(1, Kind.GENERATE)).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("하루 20번을 넘으면 1분이 지나도 막히고, 다음 날 풀린다")
    void perDay() {
        for (int i = 0; i < 20; i++) {
            limiter.consume(1, Kind.GENERATE);
            time.advance(Duration.ofMinutes(1));
        }
        assertThatThrownBy(() -> limiter.consume(1, Kind.GENERATE))
                .isInstanceOfSatisfying(AiRateLimitedException.class,
                        e -> assertThat(e.getRetryAfterSeconds()).isGreaterThan(3600));

        time.advance(Duration.ofDays(1));
        assertThatCode(() -> limiter.consume(1, Kind.GENERATE)).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("사용자별, 종류별로 따로 센다")
    void separateBuckets() {
        for (int i = 0; i < 3; i++) {
            limiter.consume(1, Kind.GENERATE);
        }
        assertThatCode(() -> limiter.consume(2, Kind.GENERATE)).doesNotThrowAnyException();
        assertThatCode(() -> limiter.consume(1, Kind.ASSIST)).doesNotThrowAnyException();
    }
}
