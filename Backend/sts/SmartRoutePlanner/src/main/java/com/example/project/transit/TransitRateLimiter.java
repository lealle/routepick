package com.example.project.transit;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import io.github.bucket4j.ConsumptionProbe;
import io.github.bucket4j.TimeMeter;

/**
 * 전철 시간 조회 횟수 제한. 회원별 제한은 AiRateLimiter와 같은 토큰 버킷입니다.
 * 서버 전체 제한은 최근 24시간에 보낸 시각을 모두 세어 어느 24시간에도 넘지 않게 합니다. 버킷은 다시 차는 때의 앞뒤로 두 배까지 나갈 수 있습니다.
 * 횟수는 서버 메모리에 있어 서버를 다시 켜면 처음부터 셉니다(서버 한 대 기준).
 */
@Component
class TransitRateLimiter {

    private static final long DAY_NANOS = Duration.ofDays(1).toNanos();

    private final Map<Integer, Bucket> members = new ConcurrentHashMap<>();
    private final Deque<Long> sent = new ArrayDeque<>();
    private final TransitProperties properties;
    private final TimeMeter timeMeter;

    @Autowired
    TransitRateLimiter(TransitProperties properties) {
        this(properties, TimeMeter.SYSTEM_MILLISECONDS);
    }

    /** 테스트에서 시간을 조절할 때 씁니다. */
    TransitRateLimiter(TransitProperties properties, TimeMeter timeMeter) {
        this.properties = properties;
        this.timeMeter = timeMeter;
    }

    /** 한 번 쓸 수 있으면 차감하고, 아니면 다시 시도할 수 있는 초를 담아 예외를 던집니다. */
    void consume(Integer memberId) {
        ConsumptionProbe probe = members.computeIfAbsent(memberId, k -> newBucket()).tryConsumeAndReturnRemaining(1);
        if (!probe.isConsumed()) {
            throw limited(probe.getNanosToWaitForRefill());
        }
        consumeTotal();
    }

    private synchronized void consumeTotal() {
        long now = timeMeter.currentTimeNanos();
        while (!sent.isEmpty() && now - sent.peekFirst() >= DAY_NANOS) {
            sent.removeFirst();
        }
        if (sent.size() >= properties.totalPerDay()) {
            throw limited(sent.isEmpty() ? DAY_NANOS : sent.peekFirst() + DAY_NANOS - now);
        }
        sent.addLast(now);
    }

    private static TransitRateLimitedException limited(long nanos) {
        return new TransitRateLimitedException(TimeUnit.NANOSECONDS.toSeconds(nanos) + 1);
    }

    private Bucket newBucket() {
        int perMinute = properties.perMinute();
        int perDay = properties.perDay();
        return Bucket.builder()
                .addLimit(Bandwidth.builder().capacity(perMinute).refillGreedy(perMinute, Duration.ofMinutes(1)).build())
                .addLimit(Bandwidth.builder().capacity(perDay).refillIntervally(perDay, Duration.ofDays(1)).build())
                .withCustomTimePrecision(timeMeter)
                .build();
    }
}
