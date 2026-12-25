package com.example.project;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:authflow;MODE=Oracle;DB_CLOSE_DELAY=-1",
    "spring.datasource.driver-class-name=org.h2.Driver",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "spring.jpa.hibernate.ddl-auto=create-drop",
    "application.security.jwt.expiration=3600000",
    "application.security.jwt.refresh-token.expiration=86400000",
    "hashids.salt=test-only", "hashids.min-length=8",
    "google.maps.apiKey=offline", "google.places.api-key=offline",
    "app.ai-generation.internal-api-key=offline",
    "app.ai-generation.base-url=http://127.0.0.1:1"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE, printOnlyOnFailure = false)
class LocalAuthFlowTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    @DynamicPropertySource
    static void signingKey(DynamicPropertyRegistry registry) {
        byte[] bytes = new byte[48];
        new SecureRandom().nextBytes(bytes);
        String key = Base64.getEncoder().encodeToString(bytes);
        registry.add("application.security.jwt.secret-key", () -> key);
    }

    private JsonNode submit(String endpoint, Map<String, Object> body) throws Exception {
        var response = mvc.perform(post("/api/v1/auth/" + endpoint)
                .contentType("application/json").content(json.writeValueAsBytes(body)))
                .andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(200);
        return json.readTree(response.getContentAsByteArray());
    }

    @Test
    void registerThenLoginAndReadOwnProfile() throws Exception {
        String email = "tester@example.invalid";
        String password = UUID.randomUUID().toString();
        submit("register", Map.of("email", email, "password", password, "nickname", "tester",
                "age", 25, "over14", true, "termsAgreed", true));
        JsonNode login = submit("authenticate", Map.of("email", email, "password", password));
        assertThat(login.path("access_token").asText().isBlank()).isFalse();
        assertThat(login.path("refresh_token").asText().isBlank()).isFalse();
        assertThat(login.path("user_id").asInt()).isPositive();
        var profile = mvc.perform(get("/api/user/me")
                .header("Authorization", "Bearer " + login.get("access_token").asText()))
                .andReturn().getResponse();
        assertThat(profile.getStatus()).isEqualTo(200);
        JsonNode user = json.readTree(profile.getContentAsByteArray());
        assertThat(user.path("email").asText()).isEqualTo(email);
        assertThat(user.path("id").asInt()).isEqualTo(login.path("user_id").asInt());
        assertThat(user.has("password")).isFalse();
    }

    /** 연락처를 넣지 않은 기본 설정에서는 전철 시간 조회가 꺼져 있습니다. */
    @Test
    void transitLookupNeedsLoginAndIsOffByDefault() throws Exception {
        String leg = "{\"from\":{\"lat\":35.68,\"lng\":139.76},\"to\":{\"lat\":35.1,\"lng\":138.85},\"departAt\":\"2026-12-28T09:30\"}";
        assertThat(mvc.perform(post("/api/transit/leg").contentType("application/json").content(leg))
                .andReturn().getResponse().getStatus()).isEqualTo(401);
        assertThat(mvc.perform(get("/api/transit")).andReturn().getResponse().getStatus()).isEqualTo(401);

        String token = "Bearer " + submit("register", Map.of("email", "transit@example.invalid", "password", UUID.randomUUID().toString(),
                "nickname", "transit", "over14", true, "termsAgreed", true)).path("access_token").asText();
        assertThat(mvc.perform(get("/api/transit").header("Authorization", token))
                .andReturn().getResponse().getContentAsString()).isEqualTo("{\"enabled\":false}");
        assertThat(mvc.perform(post("/api/transit/leg").header("Authorization", token).contentType("application/json").content(leg))
                .andReturn().getResponse().getContentAsString()).isEqualTo("{\"status\":\"off\"}");
    }

    @Test
    void rapidLoginsReturnDistinctTokens() throws Exception {
        String email = "rapid@example.invalid";
        String password = UUID.randomUUID().toString();
        var account = submit("register", Map.of("email", email, "password", password,
                "nickname", "rapid", "over14", true, "termsAgreed", true));
        var seen = new java.util.HashSet<String>();
        seen.add(account.path("access_token").asText());
        for (int i = 0; i < 3; i++) {
            JsonNode result = submit("authenticate", Map.of("email", email, "password", password));
            assertThat(seen.add(result.path("access_token").asText())).isTrue();
        }
    }

    @Test
    void acceptsLongEmailWithinColumnLimit() throws Exception {
        String email = "u".repeat(60) + "@" + "d".repeat(28) + ".invalid";
        submit("register", Map.of("email", email, "password", UUID.randomUUID().toString(),
                "nickname", "long", "over14", true, "termsAgreed", true));
    }

    @Test
    void rejectAnonymousAccessAndWrongPassword() throws Exception {
        int status = mvc.perform(get("/api/user/me")).andReturn().getResponse().getStatus();
        assertThat(status).isIn(401, 403);
        String email = "denied@example.invalid";
        submit("register", Map.of("email", email, "password", UUID.randomUUID().toString(),
                "nickname", "denied", "over14", true, "termsAgreed", true));
        var failed = mvc.perform(post("/api/v1/auth/authenticate").contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("email", email, "password", "wrong"))))
                .andReturn().getResponse();
        assertThat(failed.getStatus()).isBetween(400, 499);
        assertThat(failed.getContentAsString().contains("access_token")).isFalse();
    }
}
