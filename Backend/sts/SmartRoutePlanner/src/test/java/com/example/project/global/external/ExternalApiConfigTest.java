package com.example.project.global.external;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import com.example.project.global.controller.MapsProxyController;
import com.example.project.place.service.GooglePlacesClient;

/** 설정 바인딩과 빈 연결이 실제 Spring 컨텍스트에서 맞는지 확인합니다 (DB 없이). */
class ExternalApiConfigTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(ExternalApiConfig.class, GooglePlacesClient.class, MapsProxyController.class)
            .withPropertyValues("google.places.api-key=test", "google.maps.apiKey=test");

    @Test
    void 값을_주지_않으면_기본_타임아웃과_재시도_설정을_쓴다() {
        runner.run(ctx -> {
            assertThat(ctx).hasNotFailed();
            GoogleApiProperties props = ctx.getBean(GoogleApiProperties.class);
            assertThat(props.connectTimeout()).isEqualTo(Duration.ofSeconds(2));
            assertThat(props.readTimeout()).isEqualTo(Duration.ofSeconds(5));
            assertThat(props.retry().maxAttempts()).isEqualTo(3);
            assertThat(props.circuitBreaker().openDuration()).isEqualTo(Duration.ofSeconds(30));
            assertThat(ctx.getBeansOfType(ResilientCaller.class)).containsOnlyKeys("googlePlacesCaller", "googleRoutesCaller");
            assertThat(ctx).hasSingleBean(GooglePlacesClient.class).hasSingleBean(MapsProxyController.class);
        });
    }

    @Test
    void 설정으로_타임아웃을_바꿀_수_있다() {
        runner.withPropertyValues("app.external.google.read-timeout=1500ms", "app.external.google.retry.max-attempts=2")
                .run(ctx -> {
                    GoogleApiProperties props = ctx.getBean(GoogleApiProperties.class);
                    assertThat(props.readTimeout()).isEqualTo(Duration.ofMillis(1500));
                    assertThat(props.retry().maxAttempts()).isEqualTo(2);
                });
    }
}
