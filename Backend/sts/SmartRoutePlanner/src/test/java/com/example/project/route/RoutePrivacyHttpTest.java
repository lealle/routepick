package com.example.project.route;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.hashids.Hashids;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 비공개 일정 보호와 목록 응답을 실제 가입 토큰, 보안 필터, JPA와 메모리 H2로 확인합니다.
 * 장소는 먼저 등록해 두므로 외부 API를 부르지 않습니다.
 */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:routeprivacy;MODE=Oracle;DB_CLOSE_DELAY=-1",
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
class RoutePrivacyHttpTest {

    record Member(int id, String email, String nickname, String token) { }

    /** 뒤에 다른 내용이 이어지거나 중간에 끊긴 JSON을 거절합니다. */
    final ObjectMapper strictJson = new ObjectMapper().enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);

    @Autowired MockMvc mvc;
    @Autowired Hashids hashids;

    Member author;
    Member other;

    @DynamicPropertySource
    static void signingKey(DynamicPropertyRegistry registry) {
        byte[] bytes = new byte[48];
        new SecureRandom().nextBytes(bytes);
        String key = Base64.getEncoder().encodeToString(bytes);
        registry.add("application.security.jwt.secret-key", () -> key);
    }

    @BeforeEach
    void registerMembers() throws Exception {
        author = register("author");
        other = register("other");
    }

    // ---------------------------------------------------------------- 내가 만든 일정 목록

    @Test
    void 내가_만든_일정_목록은_장소가_있어도_회원_정보_없이_요약만_보낸다() throws Exception {
        long routeId = createRoute(author, "mine");
        createRoute(other, "not-mine");

        JsonNode routes = ok(send(get("/api/user/routes"), author, null));

        assertThat(routes).hasSize(1);
        assertThat(routes.at("/0/routeId").asLong()).isEqualTo(routeId);
        assertThat(routes.at("/0/title").asText()).isEqualTo("mine");
        assertThat(routes.at("/0/mainPlaceName").asText()).isEqualTo("place-1");
        assertThat(routes.get(0).fieldNames()).toIterable().containsExactlyInAnyOrder("routeId", "title",
                "startDate", "endDate", "totalDays", "mainPlaceName", "mainPlaceGoogleId");
        assertThat(routes).isEqualTo(
                ok(send(get("/api/route/member/" + hashids.encode(author.id())), author, null)));
    }

    // ---------------------------------------------------------------- helpers

    private Member register(String name) throws Exception {
        String email = name + "-" + UUID.randomUUID() + "@example.invalid";
        String nickname = name + "-nick";
        JsonNode account = ok(send(post("/api/v1/auth/register"), null, Map.of("email", email,
                "password", "synthetic-pass", "nickname", nickname, "age", 25, "gender", "F")));
        return new Member(account.get("user_id").asInt(), email, nickname, account.get("access_token").asText());
    }

    /** 장소가 두 개인 하루 일정을 만듭니다. 새 일정은 비공개입니다. */
    private long createRoute(Member member, String title) throws Exception {
        for (int i = 1; i <= 2; i++) {
            ok(send(post("/api/place"), member, Map.of("googlePlaceId", "privacy-" + i, "name", "place-" + i,
                    "lat", 37.5, "lng", 127.0, "types", List.of("park"))));
        }
        return ok(send(post("/api/route"), member, Map.of("title", title,
                "startDate", "2026-12-01", "endDate", "2026-12-01",
                "places", List.of(List.of(Map.of("placeId", "privacy-1"), Map.of("placeId", "privacy-2")))))).asLong();
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, Member member, Object body)
            throws Exception {
        if (member != null) {
            request.header("Authorization", "Bearer " + member.token());
        }
        if (body != null) {
            request.contentType("application/json").content(strictJson.writeValueAsBytes(body));
        }
        return mvc.perform(request).andReturn().getResponse();
    }

    private JsonNode ok(MockHttpServletResponse response) throws Exception {
        assertThat(response.getStatus()).isEqualTo(200);
        return strictJson.readTree(response.getContentAsByteArray());
    }
}
