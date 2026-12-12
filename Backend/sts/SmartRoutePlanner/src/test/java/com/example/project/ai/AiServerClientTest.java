package com.example.project.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import com.example.project.ai.client.AiServerClient;
import com.example.project.ai.dto.AiGenerationRequest;
import com.example.project.ai.exception.AiServerException;
import com.fasterxml.jackson.databind.JsonNode;

class AiServerClientTest {

    MockRestServiceServer server;
    AiServerClient client;
    final AiGenerationRequest request = new AiGenerationRequest(List.of("부산"), 1, List.of("바다"));

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder().baseUrl(AiGenerationProperties.defaults().baseUrl());
        server = MockRestServiceServer.bindTo(builder).build();
        client = new AiServerClient(builder.build());
    }

    @Test
    @DisplayName("FastAPI /generate에 조건을 JSON으로 보내고 응답을 그대로 돌려준다")
    void sendsRequest() {
        server.expect(requestTo("http://localhost:8000/generate"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(content().json("{\"destination\":[\"부산\"],\"days\":1,\"tags\":[\"바다\"]}"))
                .andRespond(withSuccess("{\"optimized_places\":[]}", MediaType.APPLICATION_JSON));

        JsonNode result = client.generate(request);

        assertThat(result.has("optimized_places")).isTrue();
        server.verify();
    }

    @Test
    @DisplayName("AI 서버 500 응답의 상세 내용은 밖으로 내보내지 않는다")
    void hidesUpstreamDetail() {
        server.expect(requestTo("http://localhost:8000/generate"))
                .andRespond(withServerError().body("{\"detail\":\"GEMINI_API_KEY invalid: AIza...\"}")
                        .contentType(MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> client.generate(request))
                .isInstanceOfSatisfying(AiServerException.class, e -> {
                    assertThat(e.getCode()).isEqualTo("AI_SERVER_ERROR");
                    assertThat(e.getMessage()).doesNotContain("GEMINI").doesNotContain("AIza");
                });
    }

    @Test
    @DisplayName("응답 시간 초과와 연결 실패를 구분한다")
    void timeoutAndUnavailable() {
        server.expect(requestTo("http://localhost:8000/generate")).andRespond(withException(new SocketTimeoutException("Read timed out")));
        assertThatThrownBy(() -> client.generate(request))
                .isInstanceOfSatisfying(AiServerException.class, e -> assertThat(e.getCode()).isEqualTo("AI_SERVER_TIMEOUT"));

        server.reset();
        server.expect(requestTo("http://localhost:8000/generate")).andRespond(withException(new ConnectException("refused")));
        assertThatThrownBy(() -> client.generate(request))
                .isInstanceOfSatisfying(AiServerException.class, e -> assertThat(e.getCode()).isEqualTo("AI_SERVER_UNAVAILABLE"));
    }

    @Test
    @DisplayName("내부 키가 설정돼 있으면 모든 호출에 X-Internal-Api-Key를 붙이고, 설정값을 출력해도 키는 가려진다")
    void sendsInternalKey() {
        AiGenerationProperties props = new AiGenerationProperties(null, null, null, null, null, null, null, null, null,
                " key-123 ", null, null, null, null);
        RestClient.Builder builder = AiServerClient.configure(RestClient.builder(), props);
        MockRestServiceServer keyed = MockRestServiceServer.bindTo(builder).build();
        AiServerClient keyedClient = new AiServerClient(builder.build());
        keyed.expect(requestTo("http://localhost:8000/optimize"))
                .andExpect(header("X-Internal-Api-Key", "key-123"))
                .andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));

        keyedClient.post("/optimize", java.util.Map.of("places", List.of()));

        keyed.verify();
        assertThat(props.toString()).doesNotContain("key-123").contains("****");
    }

    @Test
    @DisplayName("객체가 아닌 응답은 잘못된 응답으로 본다")
    void rejectsNonObject() {
        server.expect(requestTo("http://localhost:8000/generate"))
                .andRespond(withSuccess("[1,2]", MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> client.generate(request))
                .isInstanceOfSatisfying(AiServerException.class, e -> assertThat(e.getCode()).isEqualTo("AI_BAD_RESPONSE"));
    }
}
