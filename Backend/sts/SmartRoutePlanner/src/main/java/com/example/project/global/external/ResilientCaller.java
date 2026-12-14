package com.example.project.global.external;

import java.util.function.Supplier;

import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;

import com.example.project.global.exception.ExternalApiUnavailableException;

import io.github.resilience4j.circuitbreaker.CallNotPermittedException;
import io.github.resilience4j.circuitbreaker.CircuitBreaker;
import io.github.resilience4j.circuitbreaker.CircuitBreakerConfig;
import io.github.resilience4j.core.IntervalFunction;
import io.github.resilience4j.retry.Retry;
import io.github.resilience4j.retry.RetryConfig;

/**
 * 외부 API 호출 하나를 재시도 + 서킷 브레이커로 감쌉니다.
 * <ul>
 *   <li>재시도: 타임아웃·연결 실패(ResourceAccessException)와 5xx만. 4xx는 다시 보내도 같으므로 재시도하지 않습니다.</li>
 *   <li>서킷 브레이커: 타임아웃·5xx·429를 실패로 셉니다. 실패율이 기준을 넘으면 일정 시간 호출 자체를 막아
 *       요청 스레드가 외부 응답을 기다리며 쌓이지 않게 합니다.</li>
 *   <li>둘 다 실패하면 {@link ExternalApiUnavailableException}(503)으로 바꿔 던집니다.</li>
 * </ul>
 * 재시도가 바깥, 서킷이 안쪽이라 재시도 한 번 한 번이 서킷 통계에 들어갑니다.
 */
public class ResilientCaller {

    private final String name;
    private final CircuitBreaker circuitBreaker;
    private final Retry retry;

    public ResilientCaller(String name, CircuitBreaker circuitBreaker, Retry retry) {
        this.name = name;
        this.circuitBreaker = circuitBreaker;
        this.retry = retry;
    }

    public static ResilientCaller of(String name, GoogleApiProperties props) {
        GoogleApiProperties.CircuitBreaker cb = props.circuitBreaker();
        CircuitBreakerConfig cbConfig = CircuitBreakerConfig.custom()
                .failureRateThreshold(cb.failureRateThreshold())
                .slidingWindowSize(cb.slidingWindowSize())
                .minimumNumberOfCalls(cb.minimumNumberOfCalls())
                .waitDurationInOpenState(cb.openDuration())
                .recordException(ResilientCaller::isTransientFailure)
                .build();

        RetryConfig retryConfig = RetryConfig.custom()
                .maxAttempts(props.retry().maxAttempts())
                .intervalFunction(IntervalFunction.ofExponentialBackoff(props.retry().initialWait(), 2.0))
                .retryOnException(ResilientCaller::isRetryable)
                .build();

        return new ResilientCaller(name, CircuitBreaker.of(name, cbConfig), Retry.of(name, retryConfig));
    }

    public <T> T call(Supplier<T> externalCall) {
        Supplier<T> decorated = Retry.decorateSupplier(retry,
                CircuitBreaker.decorateSupplier(circuitBreaker, externalCall));
        try {
            return decorated.get();
        } catch (CallNotPermittedException e) {
            throw new ExternalApiUnavailableException(
                    name + " 호출이 잠시 차단되었습니다. 잠시 후 다시 시도해 주세요.", e);
        } catch (RuntimeException e) {
            if (isTransientFailure(e)) {
                throw new ExternalApiUnavailableException(name + " 응답이 없거나 오류가 계속됩니다.", e);
            }
            throw e;
        }
    }

    public CircuitBreaker.State circuitState() {
        return circuitBreaker.getState();
    }

    static boolean isRetryable(Throwable t) {
        return t instanceof ResourceAccessException || t instanceof HttpServerErrorException;
    }

    static boolean isTransientFailure(Throwable t) {
        return isRetryable(t) || t instanceof HttpClientErrorException.TooManyRequests;
    }
}
