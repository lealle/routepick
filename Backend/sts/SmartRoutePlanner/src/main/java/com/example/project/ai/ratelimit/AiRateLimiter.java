package com.example.project.ai.ratelimit;

import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.example.project.ai.AiGenerationProperties;
import com.example.project.ai.exception.AiRateLimitedException;

import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;
import io.github.bucket4j.TimeMeter;

/**
 * 사용자별 AI 호출 횟수 제한 (토큰 버킷, Bucket4j).
 *
 * <ul>
 *   <li>GENERATE(일정 생성): 1분 3번 + 하루 20번. 1분 제한은 연타를, 하루 제한은 비용 상한을 막습니다.</li>
 *   <li>ASSIST(재최적화·주변 맛집·체류 시간): 1분 20번 + 하루 200번.</li>
 * </ul>
 * 버킷은 서버 메모리에 있습니다(서버 한 대 기준). 여러 대가 되면 bucket4j-redis 같은 공유 저장소로 바꿔야 합니다.
 * 로그인한 사용자만 오므로 버킷 수는 사용자 수 × 2를 넘지 않습니다.
 */
@Component
public class AiRateLimiter {

    public enum Kind { GENERATE, ASSIST }

    private record Key(Integer userId, Kind kind) {
    }

    private final Map<Key, Bucket> buckets = new ConcurrentHashMap<>();
    private final AiGenerationProperties properties;
    private final TimeMeter timeMeter;

    @Autowired
    public AiRateLimiter(AiGenerationProperties properties) {
        this(properties, TimeMeter.SYSTEM_MILLISECONDS);
    }

    /** 테스트에서 시간을 조절할 때 씁니다. */
    public AiRateLimiter(AiGenerationProperties properties, TimeMeter timeMeter) {
        this.properties = properties;
        this.timeMeter = timeMeter;
    }

    /** 한 번 쓸 수 있으면 차감하고, 아니면 다시 시도할 수 있는 초를 담아 예외를 던집니다. */
    public void consume(Integer userId, Kind kind) {
        ConsumptionProbe probe = buckets.computeIfAbsent(new Key(userId, kind), k -> newBucket(kind))
                .tryConsumeAndReturnRemaining(1);
        if (!probe.isConsumed()) {
            long seconds = Math.max(1, TimeUnit.NANOSECONDS.toSeconds(probe.getNanosToWaitForRefill()) + 1);
            throw new AiRateLimitedException(seconds);
        }
    }

    private Bucket newBucket(Kind kind) {
        int perMinute = kind == Kind.GENERATE ? properties.generatePerMinute() : properties.assistPerMinute();
        int perDay = kind == Kind.GENERATE ? properties.generatePerDay() : properties.assistPerDay();
        return Bucket.builder()
                .addLimit(Bandwidth.builder().capacity(perMinute).refillGreedy(perMinute, Duration.ofMinutes(1)).build())
                .addLimit(Bandwidth.builder().capacity(perDay).refillIntervally(perDay, Duration.ofDays(1)).build())
                .withCustomTimePrecision(timeMeter)
                .build();
    }
}
