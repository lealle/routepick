package com.example.project.global.external;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Google API 호출 설정. 값을 따로 주지 않으면 아래 기본값을 씁니다.
 *
 * <pre>
 * app.external.google.connect-timeout=2s
 * app.external.google.read-timeout=5s
 * app.external.google.retry.max-attempts=3
 * app.external.google.retry.initial-wait=300ms
 * app.external.google.circuit-breaker.failure-rate-threshold=50
 * app.external.google.circuit-breaker.sliding-window-size=20
 * app.external.google.circuit-breaker.minimum-number-of-calls=10
 * app.external.google.circuit-breaker.open-duration=30s
 * </pre>
 */
@ConfigurationProperties(prefix = "app.external.google")
public record GoogleApiProperties(
        @DefaultValue("https://places.googleapis.com") String placesBaseUrl,
        @DefaultValue("https://routes.googleapis.com") String routesBaseUrl,
        @DefaultValue("2s") Duration connectTimeout,
        @DefaultValue("5s") Duration readTimeout,
        @DefaultValue Retry retry,
        @DefaultValue CircuitBreaker circuitBreaker) {

    public record Retry(
            @DefaultValue("3") int maxAttempts,
            @DefaultValue("300ms") Duration initialWait) {
    }

    public record CircuitBreaker(
            @DefaultValue("50") float failureRateThreshold,
            @DefaultValue("20") int slidingWindowSize,
            @DefaultValue("10") int minimumNumberOfCalls,
            @DefaultValue("30s") Duration openDuration) {
    }
}
