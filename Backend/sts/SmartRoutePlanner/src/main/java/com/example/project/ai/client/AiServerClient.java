package com.example.project.ai.client;

import java.net.SocketTimeoutException;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

import com.example.project.ai.AiGenerationProperties;
import com.example.project.ai.dto.AiGenerationRequest;
import com.example.project.ai.exception.AiServerException;
import com.fasterxml.jackson.databind.JsonNode;

import lombok.extern.slf4j.Slf4j;

/** AI(FastAPI) 서버의 /generate를 부릅니다. 타임아웃이 있고, 실패는 {@link AiServerException} 하나로 바꿉니다. */
@Slf4j
@Component
public class AiServerClient {

    private final RestClient restClient;

    public static final String INTERNAL_KEY_HEADER = "X-Internal-Api-Key";

    @Autowired
    public AiServerClient(RestClient.Builder builder, AiGenerationProperties properties) {
        this(configure(builder, properties).build());
        if (properties.internalApiKey().isEmpty()) {
            log.warn("app.ai-generation.internal-api-key가 비어 있습니다. AI 서버가 키를 요구하면 모든 호출이 401/503이 됩니다.");
        }
    }

    /** 기본 주소, 타임아웃, 내부 키 헤더를 붙입니다. */
    public static RestClient.Builder configure(RestClient.Builder builder, AiGenerationProperties properties) {
        builder.baseUrl(properties.baseUrl()).requestFactory(requestFactory(properties));
        if (!properties.internalApiKey().isEmpty()) {
            builder.defaultHeader(INTERNAL_KEY_HEADER, properties.internalApiKey());
        }
        return builder;
    }

    /** 테스트에서 가짜 서버에 붙인 RestClient를 넣을 때 씁니다. */
    public AiServerClient(RestClient restClient) {
        this.restClient = restClient;
    }

    static SimpleClientHttpRequestFactory requestFactory(AiGenerationProperties properties) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(properties.connectTimeout());
        factory.setReadTimeout(properties.readTimeout());
        return factory;
    }

    public JsonNode generate(AiGenerationRequest request) {
        return post("/generate", request);
    }

    /** 경로 재최적화(/optimize)·주변 맛집(/nearby)처럼 받은 내용을 그대로 넘기는 호출. */
    public JsonNode post(String path, Object request) {
        JsonNode body;
        try {
            body = restClient.post()
                    .uri(path)
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.APPLICATION_JSON)
                    .body(request)
                    .retrieve()
                    .body(JsonNode.class);
        } catch (RestClientResponseException e) {
            // AI 서버의 오류 본문(detail=str(e))에는 내부 정보가 들어 있을 수 있어 로그에만 상태 코드를 남깁니다.
            log.warn("AI 서버 오류 응답 path={} status={}", path, e.getStatusCode().value());
            throw new AiServerException("AI_SERVER_ERROR", "AI 서버가 일정을 만들지 못했습니다.", e);
        } catch (ResourceAccessException e) {
            boolean timeout = e.getCause() instanceof SocketTimeoutException;
            log.warn("AI 서버 연결 실패 timeout={}: {}", timeout, e.getMessage());
            throw timeout
                    ? new AiServerException("AI_SERVER_TIMEOUT", "AI 서버 응답이 너무 늦습니다.", e)
                    : new AiServerException("AI_SERVER_UNAVAILABLE", "AI 서버에 연결할 수 없습니다.", e);
        } catch (RestClientException e) {
            throw new AiServerException("AI_BAD_RESPONSE", "AI 서버 응답을 읽을 수 없습니다.", e);
        }
        if (body == null || !body.isObject()) {
            throw new AiServerException("AI_BAD_RESPONSE", "AI 서버 응답을 읽을 수 없습니다.", null);
        }
        return body;
    }
}
