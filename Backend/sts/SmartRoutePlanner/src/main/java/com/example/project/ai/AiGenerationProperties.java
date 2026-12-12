package com.example.project.ai;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * AI 일정 생성 설정. 값이 없으면 아래 기본값을 씁니다(application.properties가 저장소에 없어 코드에 기본값을 둡니다).
 *
 * @param baseUrl        AI(FastAPI) 서버 주소
 * @param connectTimeout 연결 제한 시간
 * @param readTimeout    응답 제한 시간. Gemini·SerpAPI를 거치므로 일반 API보다 길게 둡니다.
 * @param staleAfter     이 시간이 지나도 끝나지 않은 작업은 실패(TIMEOUT)로 봅니다. 서버 재시작 대비.
 * @param maxResultBytes 결과 JSON 최대 크기
 * @param pollAfterMs    프론트에 알려 줄 조회 간격
 * @param corePoolSize   동시에 처리할 작업 수
 * @param maxPoolSize    최대 동시 처리 수
 * @param queueCapacity  대기 가능한 작업 수. 넘치면 503
 */
@ConfigurationProperties(prefix = "app.ai-generation")
public record AiGenerationProperties(
        String baseUrl,
        Duration connectTimeout,
        Duration readTimeout,
        Duration staleAfter,
        Integer maxResultBytes,
        Long pollAfterMs,
        Integer corePoolSize,
        Integer maxPoolSize,
        Integer queueCapacity) {

    public AiGenerationProperties {
        baseUrl = baseUrl == null || baseUrl.isBlank() ? "http://localhost:8000" : baseUrl;
        connectTimeout = connectTimeout == null ? Duration.ofSeconds(2) : connectTimeout;
        readTimeout = readTimeout == null ? Duration.ofSeconds(90) : readTimeout;
        staleAfter = staleAfter == null ? Duration.ofMinutes(5) : staleAfter;
        maxResultBytes = maxResultBytes == null ? 1_000_000 : maxResultBytes;
        pollAfterMs = pollAfterMs == null ? 2000L : pollAfterMs;
        corePoolSize = corePoolSize == null ? 2 : corePoolSize;
        maxPoolSize = maxPoolSize == null ? 4 : maxPoolSize;
        queueCapacity = queueCapacity == null ? 20 : queueCapacity;
    }

    public static AiGenerationProperties defaults() {
        return new AiGenerationProperties(null, null, null, null, null, null, null, null, null);
    }
}
