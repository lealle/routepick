package com.example.project.global.cache;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * 장소 상세 캐시 설정. 값을 따로 주지 않으면 아래 기본값을 씁니다.
 *
 * <pre>
 * app.cache.place-details.ttl=1h
 * app.cache.place-details.maximum-size=10000
 * </pre>
 *
 * TTL을 짧게 두는 이유: Google Maps Platform 약관은 장소 내용(이름·주소·평점 등)을 오래 저장하는 것을
 * 제한합니다. 이 캐시는 "같은 장소를 짧은 시간에 여러 번 부르는 것"을 줄이는 용도이지 보관용이 아닙니다.
 */
@ConfigurationProperties(prefix = "app.cache.place-details")
public record PlaceCacheProperties(
        @DefaultValue("1h") Duration ttl,
        @DefaultValue("10000") long maximumSize) {

    public PlaceCacheProperties {
        if (ttl == null || ttl.isZero() || ttl.isNegative()) {
            throw new IllegalArgumentException("app.cache.place-details.ttl 은 0보다 커야 합니다.");
        }
        if (maximumSize <= 0) {
            throw new IllegalArgumentException("app.cache.place-details.maximum-size 는 0보다 커야 합니다.");
        }
    }
}
