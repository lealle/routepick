package com.example.project.transit;

import org.springframework.stereotype.Service;

import lombok.RequiredArgsConstructor;

/** 전철 시간 조회. 꺼져 있으면 횟수도 세지 않고 요청도 보내지 않습니다. 외부 응답을 기다리므로 트랜잭션 안에서 부르지 않습니다. */
@Service
@RequiredArgsConstructor
class TransitService {

    private final TransitProperties properties;
    private final TransitousClient client;
    private final TransitRateLimiter rateLimiter;

    boolean enabled() {
        return properties.enabled();
    }

    TransitLegResponse find(Integer memberId, TransitLegRequest request) {
        if (!enabled()) {
            return TransitLegResponse.off();
        }
        rateLimiter.consume(memberId);
        return client.plan(request);
    }
}
