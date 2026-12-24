package com.example.project.route;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.hashids.Hashids;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.example.project.place.service.GooglePlacesClient;
import com.example.project.route.domain.Route;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 응답을 받지 못한 클라이언트가 같은 Idempotency-Key로 다시 저장해도 일정이 하나인지 HTTP 경계에서 확인합니다.
 * 실제 인증 필터·컨트롤러·서비스·JPA와 메모리 H2를 쓰고, Google 호출만 막습니다.
 */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:saveonce;MODE=Oracle;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=10000",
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
@ExtendWith(OutputCaptureExtension.class)
class RouteSaveOnceTest {

    private static final String TITLE = "가을 서울 여행";

    /** 3일차가 비어 있는 5일, 6장소 일정. */
    private static final List<List<String>> FIVE_DAYS =
            List.of(List.of("a", "b"), List.of("c"), List.of(), List.of("d", "e"), List.of("f"));

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired Hashids hashids;
    @Autowired JdbcTemplate db;
    @MockBean GooglePlacesClient googlePlaces;

    private String accessToken;

    @DynamicPropertySource
    static void signingKey(DynamicPropertyRegistry registry) {
        byte[] bytes = new byte[48];
        new SecureRandom().nextBytes(bytes);
        String key = Base64.getEncoder().encodeToString(bytes);
        registry.add("application.security.jwt.secret-key", () -> key);
    }

    @BeforeEach
    void startWithoutRoutes() throws Exception {
        db.update("DELETE FROM route_place");
        db.update("DELETE FROM route");
        login();
        for (String id : List.of("a", "b", "c", "d", "e", "f")) {
            assertThat(send(post("/api/place"), Map.of("googlePlaceId", id, "name", "장소 " + id,
                    "lat", 37.5, "lng", 127.0, "types", List.of("park"),
                    "photoReferences", List.of(), "htmlAttributions", List.of())).getStatus()).isEqualTo(200);
        }
    }

    @AfterEach
    void neverCallsGoogle() {
        verifyNoInteractions(googlePlaces);
    }

    @Test
    void 응답을_잃고_같은_키로_다시_저장하면_처음_ID를_돌려주고_일정은_하나다() throws Exception {
        String key = newKey();
        long first = savedId(create(key, plan()));

        long second = savedId(create(key, plan()));

        assertThat(second).isEqualTo(first);
        assertThat(rows("route")).isEqualTo(1);
        assertThat(rows("route_place")).isEqualTo(6);
        assertThat(placesOf(first)).isEqualTo(FIVE_DAYS);
    }

    @Test
    void 저장에_쓰지_않는_값과_키의_대소문자가_달라도_같은_시도다() throws Exception {
        String key = newKey();
        long first = savedId(create(key, plan()));
        Map<String, Object> again = plan();
        again.put("memberId", 999);
        again.put("places", FIVE_DAYS.stream().map(day -> day.stream()
                .map(id -> Map.of("placeId", id, "placeName", "다른 표시 이름", "lat", 1)).toList()).toList());

        assertThat(savedId(create(key.toUpperCase(), again))).isEqualTo(first);
        assertThat(rows("route")).isEqualTo(1);
    }

    @Test
    void 같은_키로_다른_내용을_보내면_409로_거절하고_처음_일정을_그대로_둔다() throws Exception {
        String key = newKey();
        long first = savedId(create(key, plan()));

        Map<String, Map<String, Object>> changes = new LinkedHashMap<>();
        changes.put("제목", with("title", "다른 여행"));
        changes.put("제목 없음", with("title", null));
        changes.put("시작일", with("startDate", "2026-11-30"));
        changes.put("종료일", with("endDate", "2026-12-06"));
        changes.put("종료일 없음", with("endDate", null));
        changes.put("하루 안의 순서", with("places", days("b,a", "c", "", "d,e", "f")));
        changes.put("다른 장소", with("places", days("a,b", "c", "", "d,e", "a")));
        changes.put("장소를 옆 날로 옮김", with("places", days("a", "b,c", "", "d,e", "f")));
        changes.put("빈 날의 위치", with("places", days("a,b", "", "c", "d,e", "f")));
        changes.put("빈 마지막 날 추가", with("places", days("a,b", "c", "", "d,e", "f", "")));
        changes.put("장소 목록 없음", with("places", null));

        for (var change : changes.entrySet()) {
            MockHttpServletResponse response = create(key, change.getValue());
            assertThat(response.getStatus()).as(change.getKey()).isEqualTo(409);
            JsonNode body = json.readTree(response.getContentAsByteArray());
            assertThat(body.path("code").asText()).as(change.getKey()).isEqualTo("SAVE_KEY_REUSED");
            assertThat(fieldNames(body)).as("기존 일정 ID를 알려 주지 않음")
                    .containsExactlyInAnyOrder("success", "message", "code");
            assertThat(body.path("message").asText()).isNotBlank()
                    .doesNotContain(String.valueOf(first), hashids.encode(first), key);
        }
        assertThat(rows("route")).isEqualTo(1);
        assertThat(db.queryForObject("SELECT title FROM route", String.class)).isEqualTo(TITLE);
        assertThat(placesOf(first)).isEqualTo(FIVE_DAYS);
    }

    @Test
    void 키가_없거나_다르면_같은_일정도_따로_만든다() throws Exception {
        long one = savedId(create(null, plan()));
        long two = savedId(create(null, plan()));
        long three = savedId(create(newKey(), plan()));
        long four = savedId(create(newKey(), plan()));

        assertThat(List.of(one, two, three, four)).doesNotHaveDuplicates();
        assertThat(rows("route")).isEqualTo(4);
    }

    @Test
    void 다른_계정이_같은_키를_써도_서로의_일정에_닿지_않는다() throws Exception {
        String key = newKey();
        long mine = savedId(create(key, plan()));

        login();
        long theirs = savedId(create(key, plan()));
        MockHttpServletResponse theirChange = create(key, with("title", "다른 여행"));

        assertThat(theirs).isNotEqualTo(mine);
        assertThat(theirChange.getStatus()).isEqualTo(409);
        assertThat(rows("route")).isEqualTo(2);
        assertThat(db.queryForObject("SELECT COUNT(DISTINCT memberid) FROM route", Integer.class)).isEqualTo(2);
    }

    @ParameterizedTest
    @ValueSource(strings = { "", "   ", "1-1-1-1-1", "not-a-uuid", "3f2504e04f8941d39a0c0305e82c3301",
            "{3f2504e0-4f89-41d3-9a0c-0305e82c3301}", "3f2504e0-4f89-41d3-9a0c-0305e82c330g",
            "3f2504e0-4f89-41d3-9a0c-0305e82c3301,3f2504e0-4f89-41d3-9a0c-0305e82c3302" })
    void UUID가_아닌_키는_저장하지_않고_400이다(String key) throws Exception {
        MockHttpServletResponse response = create(key, plan());

        assertThat(response.getStatus()).isEqualTo(400);
        JsonNode body = json.readTree(response.getContentAsByteArray());
        assertThat(body.path("code").asText()).isEqualTo("INVALID_REQUEST");
        if (!key.isBlank()) {
            assertThat(body.toString()).doesNotContain(key);
        }
        assertThat(rows("route")).isZero();
    }

    @Test
    void 같은_키로_동시에_저장해도_하나만_남고_모두_같은_ID를_받는다() throws Exception {
        for (int round = 1; round <= 10; round++) {
            String key = newKey();
            List<Long> ids = new ArrayList<>();
            for (MockHttpServletResponse response : together(8, i -> create(key, plan()))) {
                ids.add(savedId(response));
            }
            assertThat(ids).as("%d번째", round).hasSize(8).containsOnly(ids.get(0));
            assertThat(rows("route")).isEqualTo(round);
            assertThat(rows("route_place")).isEqualTo(round * 6);
        }
    }

    @Test
    void 같은_키로_다른_내용을_동시에_저장하면_하나만_저장하고_나머지는_409다() throws Exception {
        String key = newKey();
        int saved = 0;
        for (MockHttpServletResponse response : together(8, i -> create(key, with("title", "여행 " + i)))) {
            if (response.getStatus() == 200) {
                saved++;
            } else {
                assertThat(response.getStatus()).isEqualTo(409);
                assertThat(json.readTree(response.getContentAsByteArray()).path("code").asText())
                        .isEqualTo("SAVE_KEY_REUSED");
            }
        }
        assertThat(saved).isEqualTo(1);
        assertThat(rows("route")).isEqualTo(1);
    }

    @Test
    void 장소를_저장하다_실패하면_모두_되돌리고_같은_키를_다시_쓸_수_있다() throws Exception {
        String key = newKey();
        // 첫날 두 번째 장소에서 실패합니다. 이때 일정과 첫 장소는 이미 INSERT된 상태입니다.
        db.execute("ALTER TABLE route_place ADD CONSTRAINT ck_test_fail CHECK (order_index < 2)");
        MockHttpServletResponse failed;
        try {
            failed = create(key, plan());
        } finally {
            db.execute("ALTER TABLE route_place DROP CONSTRAINT ck_test_fail");
        }

        assertThat(failed.getStatus()).isEqualTo(409);
        assertThat(json.readTree(failed.getContentAsByteArray()).path("code").asText())
                .as("다른 제약 위반을 중복 저장으로 보지 않음").isEqualTo("DATA_CONFLICT");
        assertThat(rows("route")).isZero();
        assertThat(rows("route_place")).isZero();

        long id = savedId(create(key, plan()));
        assertThat(rows("route")).isEqualTo(1);
        assertThat(placesOf(id)).isEqualTo(FIVE_DAYS);
    }

    @Test
    void 저장한_뒤_고친_일정은_늦은_재시도가_되돌리지_않는다() throws Exception {
        String key = newKey();
        long id = savedId(create(key, plan()));
        assertThat(send(put("/api/route/" + hashids.encode(id)), with("title", "고친 여행")).getStatus()).isEqualTo(200);

        assertThat(savedId(create(key, plan()))).isEqualTo(id);

        assertThat(db.queryForObject("SELECT title FROM route", String.class)).isEqualTo("고친 여행");
    }

    @Test
    void 일정을_지우면_같은_키로_새로_저장한다() throws Exception {
        String key = newKey();
        long id = savedId(create(key, plan()));
        assertThat(send(delete("/api/route/" + hashids.encode(id)), null).getStatus()).isEqualTo(200);

        assertThat(savedId(create(key, plan()))).isNotEqualTo(id);
        assertThat(rows("route")).isEqualTo(1);
    }

    @Test
    void 키와_토큰과_제목은_로그에_남지_않고_키는_원문으로_저장되지_않는다(CapturedOutput output) throws Exception {
        String key = newKey();
        together(8, i -> create(key, plan())); // 유니크 위반 로그까지 만듭니다.
        create(key, with("title", "비밀 제목"));
        create("wrong-" + key, plan());

        String uuid = key.toLowerCase();
        assertThat(output.getAll().toLowerCase()).doesNotContain(uuid)
                .doesNotContain(accessToken.toLowerCase(), TITLE, "비밀 제목");
        assertThat(db.queryForList("SELECT * FROM route").toString().toLowerCase()).doesNotContain(uuid);
    }

    /** GET /api/user/routes 처럼 Route를 그대로 돌려주는 응답이 있습니다. */
    @Test
    void 저장_키는_일정_JSON에_나오지_않는다() {
        JsonNode route = json.valueToTree(new Route());

        assertThat(fieldNames(route)).containsExactlyInAnyOrder(
                "id", "user", "title", "startDate", "endDate", "totalDays", "routePlaces", "public");
    }

    // ---------------------------------------------------------------

    private interface Request {
        MockHttpServletResponse send(int index) throws Exception;
    }

    private static List<MockHttpServletResponse> together(int count, Request request) throws Exception {
        CyclicBarrier start = new CyclicBarrier(count);
        ExecutorService pool = Executors.newFixedThreadPool(count);
        try {
            List<Callable<MockHttpServletResponse>> calls = new ArrayList<>();
            for (int i = 0; i < count; i++) {
                int index = i;
                calls.add(() -> {
                    start.await();
                    return request.send(index);
                });
            }
            List<MockHttpServletResponse> responses = new ArrayList<>();
            for (Future<MockHttpServletResponse> call : pool.invokeAll(calls)) {
                responses.add(call.get());
            }
            return responses;
        } finally {
            pool.shutdownNow();
        }
    }

    private void login() throws Exception {
        accessToken = null;
        String email = UUID.randomUUID() + "@example.invalid";
        String password = UUID.randomUUID().toString();
        send(post("/api/v1/auth/register"), Map.of("email", email, "password", password,
                "nickname", "tester", "over14", true, "termsAgreed", true));
        accessToken = json.readTree(send(post("/api/v1/auth/authenticate"),
                Map.of("email", email, "password", password)).getContentAsByteArray()).get("access_token").asText();
    }

    private MockHttpServletResponse create(String key, Map<String, Object> body) throws Exception {
        MockHttpServletRequestBuilder request = post("/api/route");
        if (key != null) {
            request.header("Idempotency-Key", key);
        }
        return send(request, body);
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

    /** 기존 클라이언트가 읽는 응답 그대로인지도 봅니다: 200과 숫자 ID 하나. */
    private long savedId(MockHttpServletResponse response) throws Exception {
        assertThat(response.getStatus()).isEqualTo(200);
        JsonNode body = json.readTree(response.getContentAsByteArray());
        assertThat(body.isIntegralNumber()).isTrue();
        return body.asLong();
    }

    private List<List<String>> placesOf(long id) throws Exception {
        JsonNode detail = json.readTree(send(get("/api/route/" + hashids.encode(id)), null).getContentAsByteArray());
        List<List<String>> result = new ArrayList<>();
        for (JsonNode day : detail.path("places")) {
            List<String> ids = new ArrayList<>();
            day.forEach(place -> ids.add(place.path("googlePlaceId").asText()));
            result.add(ids);
        }
        return result;
    }

    private int rows(String table) {
        return db.queryForObject("SELECT COUNT(*) FROM " + table, Integer.class);
    }

    private static List<String> fieldNames(JsonNode node) {
        List<String> names = new ArrayList<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }

    private static String newKey() {
        return UUID.randomUUID().toString();
    }

    private static Map<String, Object> plan() {
        Map<String, Object> body = new HashMap<>();
        body.put("title", TITLE);
        body.put("startDate", "2026-12-01");
        body.put("endDate", "2026-12-05");
        body.put("places", days("a,b", "c", "", "d,e", "f"));
        return body;
    }

    private static Map<String, Object> with(String field, Object value) {
        Map<String, Object> body = plan();
        body.put(field, value);
        return body;
    }

    private static List<List<Map<String, String>>> days(String... days) {
        List<List<Map<String, String>>> result = new ArrayList<>();
        for (String day : days) {
            result.add(day.isEmpty() ? List.of()
                    : List.of(day.split(",")).stream().map(id -> Map.of("placeId", id)).toList());
        }
        return result;
    }
}
