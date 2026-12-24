package com.example.project.security.auth;

import java.time.Duration;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

import org.springframework.stereotype.Component;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;

import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;

/**
 * 한 계정의 비밀번호를 계속 바꿔 가며 넣어 보는 것을 막습니다. 연속 10번까지 받고, 그 뒤에는 1분에 한 번만 받습니다.
 * 완전히 잠그지 않으므로 다른 사람이 일부러 틀려도 주인은 잠시 뒤 들어갈 수 있습니다.
 * <p>
 * 접속 주소는 프록시 뒤에서 모두 같게 보일 수 있어 쓰지 않습니다. 횟수는 서버 메모리에 있어 서버를 다시 켜면 처음부터 셉니다(서버 한 대 기준).
 */
@Component
class LoginAttemptLimiter {

    static final int ATTEMPTS = 10;

    /** 10분이면 횟수가 모두 돌아오므로 그 뒤에는 기억할 필요가 없습니다. 없는 이메일을 많이 보내도 메모리는 늘지 않습니다. */
    private final Cache<String, Bucket> attempts = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofMinutes(ATTEMPTS)).maximumSize(100_000).build();

    /** 비밀번호를 확인하기 전에 셉니다. 동시에 보낸 요청도 10번을 넘길 수 없습니다. */
    void beforeCheck(String email) {
        ConsumptionProbe probe = attempts.get(key(email), k -> newBucket()).tryConsumeAndReturnRemaining(1);
        if (!probe.isConsumed()) {
            throw new LoginRateLimitedException(TimeUnit.NANOSECONDS.toSeconds(probe.getNanosToWaitForRefill()) + 1);
        }
    }

    void succeeded(String email) {
        attempts.invalidate(key(email));
    }

    private static String key(String email) {
        return email == null ? "" : email.strip().toLowerCase(Locale.ROOT);
    }

    private static Bucket newBucket() {
        return Bucket.builder()
                .addLimit(Bandwidth.builder().capacity(ATTEMPTS).refillGreedy(ATTEMPTS, Duration.ofMinutes(ATTEMPTS)).build())
                .build();
    }
}
