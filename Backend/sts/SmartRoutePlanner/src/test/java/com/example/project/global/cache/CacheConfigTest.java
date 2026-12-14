package com.example.project.global.cache;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.cache.CacheManager;

class CacheConfigTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(CacheConfig.class);

    @Test
    void 기본값은_1시간_만개() {
        runner.run(ctx -> {
            PlaceCacheProperties props = ctx.getBean(PlaceCacheProperties.class);
            assertThat(props.ttl()).isEqualTo(Duration.ofHours(1));
            assertThat(props.maximumSize()).isEqualTo(10_000);
            assertThat(ctx.getBean(CacheManager.class).getCacheNames()).containsExactly(CacheNames.PLACE_DETAILS);
        });
    }

    @Test
    void 설정값으로_바꿀_수_있다() {
        runner.withPropertyValues("app.cache.place-details.ttl=10m", "app.cache.place-details.maximum-size=500")
                .run(ctx -> {
                    PlaceCacheProperties props = ctx.getBean(PlaceCacheProperties.class);
                    assertThat(props.ttl()).isEqualTo(Duration.ofMinutes(10));
                    assertThat(props.maximumSize()).isEqualTo(500);
                });
    }

    @Test
    void 등록하지_않은_이름의_캐시는_만들지_않는다() {
        runner.run(ctx -> assertThat(ctx.getBean(CacheManager.class).getCache("plaecDetails")).isNull());
    }

    @Test
    void TTL이_0이면_시작하지_않는다() {
        runner.withPropertyValues("app.cache.place-details.ttl=0s")
                .run(ctx -> assertThat(ctx).hasFailed());
        assertThatThrownBy(() -> new PlaceCacheProperties(Duration.ZERO, 1))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
