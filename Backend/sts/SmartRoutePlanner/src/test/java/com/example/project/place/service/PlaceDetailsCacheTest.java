package com.example.project.place.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.ExpectedCount.manyTimes;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.cache.CacheManager;
import org.springframework.cache.caffeine.CaffeineCache;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import com.example.project.global.cache.CacheConfig;
import com.example.project.global.cache.CacheNames;
import com.example.project.global.exception.PlaceApiException;
import com.example.project.global.external.GoogleApiProperties;
import com.example.project.global.external.ResilientCaller;
import com.example.project.place.dto.PlaceRequestDto;
import com.github.benmanes.caffeine.cache.Ticker;
import com.github.benmanes.caffeine.cache.stats.CacheStats;

/**
 * 실제 스프링 프록시(@EnableCaching)를 거쳐 GooglePlacesClient 캐시를 확인합니다.
 * Google 대신 MockRestServiceServer가 응답하고, 몇 번 불렸는지 직접 셉니다.
 * 시간은 가짜 Ticker로 움직입니다(실제로 1시간 기다리지 않음).
 */
class PlaceDetailsCacheTest {

    private static final String BASE = "http://places.test";

    static final AtomicLong NOW = new AtomicLong();

    private AnnotationConfigApplicationContext ctx;
    private MockRestServiceServer server;
    private GooglePlacesClient client;
    private final AtomicInteger googleCalls = new AtomicInteger();

    @Configuration
    @Import(CacheConfig.class)
    static class TestConfig {

        @Bean
        Ticker ticker() {
            return NOW::get;
        }

        @Bean
        RestTemplate googleRestTemplate() {
            return new RestTemplate();
        }

        @Bean
        GooglePlacesClient googlePlacesClient(RestTemplate googleRestTemplate) {
            GoogleApiProperties props = new GoogleApiProperties(BASE, BASE, Duration.ofSeconds(1),
                    Duration.ofSeconds(1), new GoogleApiProperties.Retry(1, Duration.ofMillis(1)),
                    new GoogleApiProperties.CircuitBreaker(50f, 10, 100, Duration.ofMinutes(1)));
            return new GooglePlacesClient(googleRestTemplate, ResilientCaller.of("googlePlaces", props),
                    props, "test-key");
        }
    }

    @BeforeEach
    void setUp() {
        NOW.set(0);
        ctx = new AnnotationConfigApplicationContext(TestConfig.class);
        server = MockRestServiceServer.bindTo(ctx.getBean(RestTemplate.class)).build();
        client = ctx.getBean(GooglePlacesClient.class);
    }

    @AfterEach
    void tearDown() {
        ctx.close();
    }

    private static String body(String id) {
        return """
                {"id":"%s","displayName":{"text":"%s-이름"},"formattedAddress":"서울",
                 "location":{"latitude":37.55,"longitude":126.98},"rating":4.5,"userRatingCount":10,
                 "types":["tourist_attraction"],"photos":[{"name":"places/%s/photos/1"}]}
                """.formatted(id, id, id);
    }

    /** 요청 경로의 placeId로 응답을 만들고, 몇 번 불렸는지 셉니다. delayMs 동안 응답을 늦출 수 있습니다. */
    private void googleAnswers(long delayMs) {
        server.expect(manyTimes(), request -> { })
                .andRespond(request -> {
                    googleCalls.incrementAndGet();
                    if (delayMs > 0) {
                        try {
                            Thread.sleep(delayMs);
                        } catch (InterruptedException e) {
                            Thread.currentThread().interrupt();
                        }
                    }
                    String path = request.getURI().getPath();
                    String id = path.substring(path.lastIndexOf('/') + 1);
                    ClientHttpResponse res = withSuccess(body(id), MediaType.APPLICATION_JSON).createResponse(request);
                    return res;
                });
    }

    private CacheStats stats() {
        CaffeineCache cache = (CaffeineCache) ctx.getBean(CacheManager.class).getCache(CacheNames.PLACE_DETAILS);
        return cache.getNativeCache().stats();
    }

    @Test
    void 같은_장소를_다시_부르면_Google은_한_번만_부른다() {
        googleAnswers(0);

        PlaceRequestDto first = client.fetchPlaceDetails("abc");
        PlaceRequestDto second = client.fetchPlaceDetails("abc");
        client.fetchPlaceDetails("abc");

        assertThat(googleCalls).hasValue(1);
        assertThat(second.getName()).isEqualTo(first.getName()).isEqualTo("abc-이름");
        assertThat(stats().hitCount()).isEqualTo(2);
        assertThat(stats().missCount()).isEqualTo(1);
    }

    @Test
    void 다른_장소는_따로_부른다() {
        googleAnswers(0);

        client.fetchPlaceDetails("a");
        client.fetchPlaceDetails("b");
        client.fetchPlaceDetails("a");

        assertThat(googleCalls).hasValue(2);
    }

    @Test
    void TTL이_지나면_다시_부른다() {
        googleAnswers(0);

        client.fetchPlaceDetails("abc");
        NOW.addAndGet(Duration.ofMinutes(59).toNanos());
        client.fetchPlaceDetails("abc");
        assertThat(googleCalls).hasValue(1);

        NOW.addAndGet(Duration.ofMinutes(2).toNanos());
        client.fetchPlaceDetails("abc");
        assertThat(googleCalls).hasValue(2);
    }

    @Test
    void 실패는_캐시하지_않고_원래_예외_그대로_나온다() {
        AtomicInteger n = new AtomicInteger();
        server.expect(manyTimes(), request -> { })
                .andRespond(request -> {
                    googleCalls.incrementAndGet();
                    if (n.getAndIncrement() == 0) {
                        return withStatus(HttpStatus.NOT_FOUND).createResponse(request);
                    }
                    return withSuccess(body("abc"), MediaType.APPLICATION_JSON).createResponse(request);
                });

        // 예외 타입이 바뀌면 GlobalExceptionHandler의 400/503 응답이 달라지므로 그대로여야 합니다.
        assertThatThrownBy(() -> client.fetchPlaceDetails("abc")).isExactlyInstanceOf(PlaceApiException.class);

        PlaceRequestDto ok = client.fetchPlaceDetails("abc");
        assertThat(ok.getGooglePlaceId()).isEqualTo("abc");
        assertThat(googleCalls).hasValue(2);
    }

    @Test
    void 같은_새_장소를_동시에_부르면_Google은_한_번만_부른다() throws Exception {
        googleAnswers(300);
        int threads = 10;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1);
        try {
            List<Future<PlaceRequestDto>> results = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                results.add(pool.submit(() -> {
                    start.await();
                    return client.fetchPlaceDetails("hot");
                }));
            }
            start.countDown();
            for (Future<PlaceRequestDto> f : results) {
                assertThat(f.get(10, TimeUnit.SECONDS).getGooglePlaceId()).isEqualTo("hot");
            }
        } finally {
            pool.shutdownNow();
        }
        assertThat(googleCalls).hasValue(1);
    }
}
