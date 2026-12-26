package com.example.project.route;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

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

import com.example.project.member.repository.MemberLikeRouteRepository;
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

    record Member(int id, String token) { }

    /** 뒤에 다른 내용이 이어지거나 중간에 끊긴 JSON을 거절합니다. */
    final ObjectMapper strictJson = new ObjectMapper().enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);

    @Autowired MockMvc mvc;
    @Autowired Hashids hashids;
    @Autowired MemberLikeRouteRepository likes;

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

    // ---------------------------------------------------------------- 비공개 일정의 리뷰와 좋아요

    @Test
    void 비공개_일정의_리뷰와_좋아요는_다른_회원에게_본문_없는_403이고_저장되지_않는다() throws Exception {
        long routeId = createRoute(author, "secret-title");
        ok(send(writeReview(), author, review(routeId, "secret-review")));

        assertDenied(send(readReviews(routeId), other, null), 403);
        assertDenied(send(writeReview(), other, review(routeId, "intruder")), 403);
        assertDenied(send(like(other, routeId), other, null), 403);
        assertDenied(send(readReviews(routeId), null, null), 401);

        assertThat(contents(routeId, author)).containsExactly("secret-review");
        assertThat(likes.existsByUserIdAndRouteId(other.id(), routeId)).isFalse();
    }

    @Test
    void 비공개_일정을_작성자는_그대로_쓴다() throws Exception {
        long routeId = createRoute(author, "my-private");

        ok(send(get("/api/route/" + hashids.encode(routeId)), author, null));
        ok(send(writeReview(), author, review(routeId, "my-review")));
        assertThat(send(like(author, routeId), author, null).getStatus()).isEqualTo(200);

        assertThat(contents(routeId, author)).containsExactly("my-review");
        assertLikedTitles(author, "my-private");
    }

    @Test
    void 공개_일정은_다른_회원도_읽고_쓰며_다시_비공개로_바꾸면_막히고_제목이_빠진다() throws Exception {
        long routeId = createRoute(author, "shared-title");
        long alwaysPublic = createRoute(author, "always-public");
        setPublic(routeId, true);
        setPublic(alwaysPublic, true);

        ok(send(get("/api/route/" + hashids.encode(routeId)), null, null));
        ok(send(writeReview(), other, review(routeId, "from-other")));
        for (long id : List.of(routeId, alwaysPublic)) {
            assertThat(send(like(other, id), other, null).getStatus()).isEqualTo(200);
        }
        assertThat(contents(routeId, other)).containsExactly("from-other");
        assertLikedTitles(other, "shared-title", "always-public");

        setPublic(routeId, false);

        assertDenied(send(readReviews(routeId), other, null), 403);
        assertLikedTitles(other, "always-public");
        assertThat(contents(routeId, author)).containsExactly("from-other");

        setPublic(routeId, true);
        assertLikedTitles(other, "shared-title", "always-public");
    }

    @Test
    void 다른_회원의_리뷰와_좋아요가_있어도_작성자만_일정을_지운다() throws Exception {
        long routeId = createRoute(author, "to-delete");
        setPublic(routeId, true);
        ok(send(writeReview(), other, review(routeId, "from-other")));
        assertThat(send(like(other, routeId), other, null).getStatus()).isEqualTo(200);
        String url = "/api/route/" + hashids.encode(routeId);

        assertThat(send(delete(url), other, null).getStatus()).isEqualTo(400); // 기존 거절 응답
        assertThat(contents(routeId, other)).containsExactly("from-other");

        assertThat(send(delete(url), author, null).getStatus()).isEqualTo(200);

        assertThat(send(get(url), author, null).getStatus()).isEqualTo(400);
        assertThat(contents(routeId, other)).isEmpty();
        assertLikedTitles(other);
    }

    // ---------------------------------------------------------------- 리뷰 길이

    @Test
    void 리뷰는_5000자까지_쓰고_고치며_넘으면_400과_이유를_알리고_저장하지_않는다() throws Exception {
        long routeId = createRoute(author, "long-review");
        String longest = "가".repeat(5000);
        long reviewId = ok(send(writeReview(), author, review(routeId, longest))).asLong();
        MockHttpServletRequestBuilder edit = put("/api/review/" + hashids.encode(reviewId));

        for (MockHttpServletRequestBuilder tooLong : List.of(writeReview(), edit)) {
            MockHttpServletResponse response = send(tooLong, author, review(routeId, longest + "나"));

            assertThat(response.getStatus()).isEqualTo(400);
            assertThat(strictJson.readTree(response.getContentAsByteArray()).path("message").asText()).contains("5,000자");
        }
        assertThat(contents(routeId, author)).containsExactly(longest);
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
        assertThat(routes.at("/0/mainPlaceGoogleId").asText()).isEqualTo("privacy-1");
        assertThat(routes.get(0).fieldNames()).toIterable().containsExactlyInAnyOrder("routeId", "title",
                "startDate", "endDate", "totalDays", "mainPlaceGoogleId");
        assertThat(routes).isEqualTo(
                ok(send(get("/api/route/member/" + hashids.encode(author.id())), author, null)));
    }

    // ---------------------------------------------------------------- helpers

    private Member register(String name) throws Exception {
        String email = name + "-" + UUID.randomUUID() + "@example.invalid";
        JsonNode account = ok(send(post("/api/v1/auth/register"), null, Map.of("email", email,
                "password", "synthetic-pass", "nickname", name + "-nick", "over14", true, "termsAgreed", true)));
        return new Member(account.get("user_id").asInt(), account.get("access_token").asText());
    }

    private static MockHttpServletRequestBuilder writeReview() {
        return post("/api/review");
    }

    private static Map<String, Object> review(long routeId, String content) {
        return Map.of("routeId", routeId, "dayIndex", 1, "content", content);
    }

    private MockHttpServletRequestBuilder readReviews(long routeId) {
        return get("/api/review/" + hashids.encode(routeId) + "/1");
    }

    private MockHttpServletRequestBuilder like(Member member, long routeId) {
        return post("/api/v1/users/" + member.id() + "/routes/" + hashids.encode(routeId) + "/likes");
    }

    private void setPublic(long routeId, boolean isPublic) throws Exception {
        ok(send(patch("/api/route/" + hashids.encode(routeId) + "/visibility"), author, Map.of("isPublic", isPublic)));
    }

    private List<String> contents(long routeId, Member viewer) throws Exception {
        return ok(send(readReviews(routeId), viewer, null)).findValuesAsText("content");
    }

    /** 좋아요 목록 두 곳이 모두 이 제목들만, 회원 정보 없이 보내는지 확인합니다. */
    private void assertLikedTitles(Member member, String... titles) throws Exception {
        for (String url : List.of("/api/user/likes", "/api/v1/users/" + member.id() + "/likes")) {
            JsonNode body = ok(send(get(url), member, null));
            assertThat(body.findValuesAsText("routeName")).as(url).containsExactlyInAnyOrder(titles);
            assertThat(body).as(url).allSatisfy(item -> assertThat(item.fieldNames()).toIterable()
                    .containsExactlyInAnyOrder("likeId", "routeId", "routeName", "likeDate"));
        }
    }

    private static void assertDenied(MockHttpServletResponse response, int status) throws Exception {
        assertThat(response.getStatus()).isEqualTo(status);
        assertThat(response.getContentAsString()).isEmpty();
    }

    /** 장소가 두 개인 하루 일정을 만듭니다. 새 일정은 비공개입니다. */
    private long createRoute(Member member, String title) throws Exception {
        for (int i = 1; i <= 2; i++) {
            ok(send(post("/api/place"), member, Map.of("googlePlaceId", "privacy-" + i)));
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
