package com.example.project.ai;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * AI 일정 생성 설정. 값이 없으면 아래 기본값을 씁니다(application.properties가 저장소에 없어 코드에 기본값을 둡니다).
 *
 * @param baseUrl        AI(FastAPI) 서버 주소
 * @param connectTimeout 연결 제한 시간
 * @param readTimeout    응답 제한 시간. Gemini·Google Places를 거치므로 일반 API보다 길게 둡니다.
 * @param staleAfter     이 시간 안에 시작하지 못했거나, 시작한 뒤 이 시간 안에 끝나지 않은 작업은 실패(TIMEOUT)로 봅니다.
 * @param maxResultBytes 결과 JSON 최대 크기
 * @param pollAfterMs    프론트에 알려 줄 조회 간격
 * @param corePoolSize   동시에 처리할 작업 수. 최대보다 작으면 대기열이 가득 찬 뒤에야 최대까지 늘어납니다
 * @param maxPoolSize    최대 동시 처리 수
 * @param queueCapacity  대기 가능한 작업 수. 넘치면 503
 * @param internalApiKey AI 서버에 보낼 내부 키(X-Internal-Api-Key). AI 서버의 INTERNAL_API_KEY와 같은 값. 환경변수로만 넣습니다
 * @param generatePerMinute 사용자 한 명이 1분에 새로 만들 수 있는 생성 작업 수
 * @param generatePerDay    하루 생성 작업 수
 * @param assistPerMinute   경로 재최적화·주변 맛집 검색의 1분 횟수
 * @param assistPerDay      경로 재최적화·주변 맛집 검색의 하루 횟수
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
        Integer queueCapacity,
        String internalApiKey,
        Integer generatePerMinute,
        Integer generatePerDay,
        Integer assistPerMinute,
        Integer assistPerDay) {

    public AiGenerationProperties {
        baseUrl = baseUrl == null || baseUrl.isBlank() ? "http://localhost:8000" : baseUrl;
        connectTimeout = connectTimeout == null ? Duration.ofSeconds(2) : connectTimeout;
        readTimeout = readTimeout == null ? Duration.ofSeconds(90) : readTimeout;
        staleAfter = staleAfter == null ? Duration.ofMinutes(5) : staleAfter;
        maxResultBytes = maxResultBytes == null ? 1_000_000 : maxResultBytes;
        pollAfterMs = pollAfterMs == null ? 2000L : pollAfterMs;
        corePoolSize = corePoolSize == null ? 4 : corePoolSize;
        maxPoolSize = maxPoolSize == null ? 4 : maxPoolSize;
        queueCapacity = queueCapacity == null ? 20 : queueCapacity;
        internalApiKey = internalApiKey == null ? "" : internalApiKey.strip();
        generatePerMinute = generatePerMinute == null ? 3 : generatePerMinute;
        generatePerDay = generatePerDay == null ? 20 : generatePerDay;
        assistPerMinute = assistPerMinute == null ? 20 : assistPerMinute;
        assistPerDay = assistPerDay == null ? 200 : assistPerDay;
    }

    @Override
    public String toString() {
        // 내부 키가 로그에 찍히지 않게 가립니다.
        return "AiGenerationProperties[baseUrl=" + baseUrl + ", internalApiKey=" + (internalApiKey.isEmpty() ? "(없음)" : "****") + "]";
    }

    public static AiGenerationProperties defaults() {
        return new AiGenerationProperties(null, null, null, null, null, null, null, null, null,
                null, null, null, null, null);
    }
}
