package com.example.project.global.external;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestTemplate;

import com.sun.net.httpserver.HttpServer;

/**
 * 진짜 HTTP 서버(로컬, JDK 내장)가 늦게 응답할 때 읽기 타임아웃이 걸리는지 확인합니다.
 * 예전 코드(new RestTemplate())는 타임아웃이 없어 이 상황에서 끝없이 기다렸습니다.
 */
class GoogleRestTemplateTimeoutTest {

    private HttpServer server;

    @BeforeEach
    void startSlowServer() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/slow", exchange -> {
            try {
                Thread.sleep(3_000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            byte[] body = "late".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    @Test
    void 읽기_타임아웃을_넘기면_바로_실패한다() {
        GoogleApiProperties props = new GoogleApiProperties("http://x", "http://x",
                Duration.ofMillis(500), Duration.ofMillis(300),
                new GoogleApiProperties.Retry(1, Duration.ofMillis(1)),
                new GoogleApiProperties.CircuitBreaker(50f, 10, 10, Duration.ofSeconds(1)));
        RestTemplate restTemplate = ExternalApiConfig.createRestTemplate(props);
        String url = "http://127.0.0.1:" + server.getAddress().getPort() + "/slow";

        long start = System.nanoTime();
        assertThatThrownBy(() -> restTemplate.getForObject(url, String.class))
                .isInstanceOf(ResourceAccessException.class);
        long elapsedMs = Duration.ofNanos(System.nanoTime() - start).toMillis();

        assertThat(elapsedMs).isLessThan(2_000); // 서버는 3초 뒤에 응답
    }
}
