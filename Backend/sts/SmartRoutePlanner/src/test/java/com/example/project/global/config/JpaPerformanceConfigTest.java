package com.example.project.global.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;

class JpaPerformanceConfigTest {

    private final JpaPerformanceConfig config = new JpaPerformanceConfig();

    @Test
    void 배치_조회_크기_기본값을_넣는다() {
        Map<String, Object> props = new HashMap<>();
        config.jpaPerformanceDefaults().customize(props);
        assertThat(props).containsEntry("hibernate.default_batch_fetch_size", 100);
    }

    @Test
    void 설정_파일에_값이_있으면_덮어쓰지_않는다() {
        Map<String, Object> props = new HashMap<>(Map.of("hibernate.default_batch_fetch_size", "50"));
        config.jpaPerformanceDefaults().customize(props);
        assertThat(props).containsEntry("hibernate.default_batch_fetch_size", "50");
    }
}
