package com.example.project.global;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import org.hashids.Hashids;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;

import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.place.domain.Place;
import com.example.project.place.dto.PlaceRequestDto;
import com.example.project.place.repository.PlaceRepository;
import com.example.project.place.service.GooglePlacesClient;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** 실제 필터·컨트롤러·JPA와 메모리 H2로 오류 응답과 동시 등록을 HTTP 경계에서 확인합니다. Google만 목입니다. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:errorresponse;MODE=Oracle;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=10000",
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
class ErrorResponseHttpTest {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired Hashids hashids;
    @Autowired PlaceRepository places;
    @Autowired TravelUserRepository users;
    @Autowired TransactionTemplate tx;
    @MockBean GooglePlacesClient googlePlaces;

    private String email;
    private String accessToken;

    @DynamicPropertySource
    static void signingKey(DynamicPropertyRegistry registry) {
        byte[] bytes = new byte[48];
        new SecureRandom().nextBytes(bytes);
        String key = Base64.getEncoder().encodeToString(bytes);
        registry.add("application.security.jwt.secret-key", () -> key);
    }

    @BeforeEach
    void login() throws Exception {
        email = UUID.randomUUID() + "@example.invalid";
        accessToken = json.readTree(send(post("/api/v1/auth/register"), account(email)).getContentAsByteArray())
                .get("access_token").asText();
    }

    @Test
    void 해독할_수_없는_일정_번호는_조회_수정_삭제_모두_400이다() throws Exception {
        assertGeneric(send(get("/api/route/not-a-hashid"), null), 400);
        assertGeneric(send(put("/api/route/not-a-hashid"), route("여행", List.of())), 400);
        assertGeneric(send(delete("/api/route/not-a-hashid"), null), 400);
    }

    @Test
    void 없는_일정은_기존_안내와_400을_유지한다() throws Exception {
        JsonNode body = body(send(get("/api/route/" + hashids.encode(999_999)), null), 400);
        assertThat(body.path("message").asText()).isEqualTo("Route not found id=999999");
    }

    @Test
    void DB_제약에_걸린_저장은_409이고_SQL이나_제약_이름을_담지_않는다() throws Exception {
        assertGeneric(send(post("/api/route"), route("가".repeat(300), List.of())), 409);
    }

    @Test
    void 읽을_수_없는_본문은_400이고_내부_타입_이름을_담지_않는다() throws Exception {
        assertGeneric(send(post("/api/route"), Map.of("startDate", "어제")), 400);
    }

    @Test
    void 지원하지_않는_방식과_없는_주소는_500이_아니다() throws Exception {
        assertGeneric(send(put("/api/v1/auth/register"), Map.of()), 405);
        assertGeneric(send(get("/api/v1/auth/not-mapped"), null), 404);
    }

    @Test
    void 인증_오류의_상태와_안내는_그대로다() throws Exception {
        assertThat(body(send(post("/api/v1/auth/register"), account(email)), 400).path("message").asText())
                .isEqualTo("이미 가입된 이메일입니다.");
        body(send(post("/api/v1/auth/authenticate"), Map.of("email", email, "password", "wrong")), 400);
        // 프론트는 갱신 400을 "다시 로그인"으로 처리하므로 상태를 유지합니다.
        accessToken = "not.a.jwt";
        assertGeneric(send(post("/api/v1/auth/refresh-token"), null), 400);
    }

    @Test
    void 같은_새_장소를_먼저_저장한_요청이_있어도_그_장소를_돌려준다() throws Exception {
        String id = "race-" + UUID.randomUUID();
        CompletableFuture<Place> winner = saveSlowly(() -> places.saveAndFlush(place(id)));

        JsonNode saved = body(send(post("/api/place"), Map.of("googlePlaceId", id, "name", "늦은 요청",
                "lat", 37.5, "lng", 127.0, "types", List.of("park"),
                "photoReferences", List.of(), "htmlAttributions", List.of())), 200);

        assertThat(saved.path("id").asLong()).isEqualTo(winner.get(10, TimeUnit.SECONDS).getId());
        assertThat(saved.path("name").asText()).isEqualTo("먼저 저장");
    }

    @Test
    void 일정_저장_중_같은_새_장소가_먼저_저장돼도_일정이_저장된다() throws Exception {
        String id = "race-" + UUID.randomUUID();
        when(googlePlaces.fetchPlaceDetails(id)).thenAnswer(call -> {
            saveSlowly(() -> places.saveAndFlush(place(id)));
            PlaceRequestDto dto = new PlaceRequestDto();
            dto.setGooglePlaceId(id);
            dto.setName("늦은 요청");
            dto.setLat(37.5);
            dto.setLng(127.0);
            return dto;
        });

        long routeId = body(send(post("/api/route"), route("여행", List.of(id))), 200).asLong();

        JsonNode saved = body(send(get("/api/route/" + hashids.encode(routeId)), null), 200);
        assertThat(saved.at("/places/0/0/googlePlaceId").asText()).isEqualTo(id);
    }

    @Test
    void 같은_이메일로_동시에_가입하면_한_계정만_남고_내부_정보를_담지_않는다() throws Exception {
        String raced = UUID.randomUUID() + "@example.invalid";
        CompletableFuture<TravelUser> winner = saveSlowly(() -> users.saveAndFlush(
                TravelUser.builder().email(raced).nickname("first").password("x").build()));

        MockHttpServletResponse response = send(post("/api/v1/auth/register"), account(raced));

        assertGeneric(response, 409);
        assertThat(response.getContentAsString()).doesNotContain(raced);
        assertThat(users.findByEmail(raced).orElseThrow().getId())
                .isEqualTo(winner.get(10, TimeUnit.SECONDS).getId());
    }

    /** 다른 요청이 저장했지만 아직 커밋하지 않은 상태를 만들고, 잠시 뒤 커밋합니다. */
    private <T> CompletableFuture<T> saveSlowly(java.util.function.Supplier<T> save) throws Exception {
        CountDownLatch inserted = new CountDownLatch(1);
        CompletableFuture<T> done = CompletableFuture.supplyAsync(() -> tx.execute(status -> {
            T saved = save.get();
            inserted.countDown();
            try {
                Thread.sleep(700);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            return saved;
        }));
        assertThat(inserted.await(10, TimeUnit.SECONDS)).isTrue();
        return done;
    }

    private void assertGeneric(MockHttpServletResponse response, int status) throws Exception {
        JsonNode body = body(response, status);
        assertThat(body.path("success").asBoolean(true)).isFalse();
        assertThat(body.path("code").asText()).isNotBlank();
        assertThat(body.path("message").asText()).isNotBlank()
                .doesNotContainIgnoringCase("sql", "constraint", "insert", "java.", "org.", "jwt", "routeId");
    }

    private JsonNode body(MockHttpServletResponse response, int status) throws Exception {
        assertThat(response.getStatus()).isEqualTo(status);
        return json.readTree(response.getContentAsByteArray());
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (accessToken != null) {
            request.header("Authorization", "Bearer " + accessToken);
        }
        if (body != null) {
            request.contentType("application/json").content(json.writeValueAsBytes(body));
        }
        return mvc.perform(request).andReturn().getResponse();
    }

    private static Map<String, Object> account(String email) {
        return Map.of("email", email, "password", "synthetic-pass", "nickname", "tester", "age", 25, "gender", "F");
    }

    private static Map<String, Object> route(String title, List<String> placeIds) {
        return Map.of("title", title, "startDate", "2026-12-01", "endDate", "2026-12-01",
                "places", List.of(placeIds.stream().map(id -> Map.of("placeId", id)).toList()));
    }

    private static Place place(String id) {
        Place place = new Place();
        place.setGooglePlaceId(id);
        place.setName("먼저 저장");
        place.setLat(37.5);
        place.setLng(127.0);
        return place;
    }
}
