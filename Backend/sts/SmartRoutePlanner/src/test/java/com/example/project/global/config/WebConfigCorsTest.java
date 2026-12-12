package com.example.project.global.config;

import static org.assertj.core.api.Assertions.assertThat;

import org.hashids.Hashids;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.test.util.ReflectionTestUtils;

import com.example.project.global.hashid.HashidToLongConverter;

class WebConfigCorsTest {

    @Configuration
    static class ConverterConfig {
        @Bean
        HashidToLongConverter hashidToLongConverter() {
            return new HashidToLongConverter(new Hashids("test-salt", 8));
        }
    }

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(ConverterConfig.class, WebConfig.class);

    @Test
    void 설정이_없으면_로컬_개발용_출처만_허용한다() {
        runner.run(ctx -> {
            String[] origins = (String[]) ReflectionTestUtils.getField(ctx.getBean(WebConfig.class), "allowedOrigins");
            assertThat(origins).containsExactly("http://localhost:5173", "http://localhost:3000");
        });
    }

    @Test
    void 설정값으로_허용_출처를_바꿀_수_있다() {
        runner.withPropertyValues("app.cors.allowed-origins=https://example.com,https://admin.example.com")
                .run(ctx -> {
                    String[] origins = (String[]) ReflectionTestUtils.getField(ctx.getBean(WebConfig.class), "allowedOrigins");
                    assertThat(origins).containsExactly("https://example.com", "https://admin.example.com");
                });
    }
}
