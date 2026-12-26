package com.example.project.route;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.security.SecureRandom;
import java.time.LocalDate;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.stream.Stream;

import org.hashids.Hashids;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.example.project.global.cleanup.ExpiredDataCleanup;
import com.example.project.place.service.GooglePlacesClient;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

/**
 * 직접 찍은 장소, 숙소, 시각, 이동, 여러 안을 저장하고 돌려주는지 HTTP 경계에서 확인합니다.
 * 실제 인증 필터·컨트롤러·서비스·JPA와 메모리 H2를 쓰고, Google 호출만 막습니다.
 */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:tripdetail;MODE=Oracle;DB_CLOSE_DELAY=-1",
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
class RouteTripDetailTest {

    private static final String TRIP = """
            {
              "title": "합성 여행", "startDate": "2026-12-28", "endDate": "2026-12-30",
              "places": [
                [
                  { "placeId": "a", "custom": null, "stayMin": 60, "optional": false,
                    "travel": { "mode": "TRANSIT", "min": 59, "source": "transitous" }, "returnTravel": null },
                  { "placeId": null, "custom": { "name": "전망 좋은 곳", "lat": 35.123456789, "lng": -138.8 },
                    "stayMin": null, "optional": true, "travel": { "mode": "CAR", "min": null, "source": null },
                    "returnTravel": { "mode": "BUS", "min": 24, "source": "manual" } }
                ],
                [],
                [ { "placeId": "b", "custom": null, "stayMin": 0, "optional": false, "travel": null, "returnTravel": null } ]
              ],
              "days": [
                { "startTime": "09:00", "endTime": "18:00", "lodging": { "placeId": "hotel", "custom": null }, "plan": "B",
                  "otherPlans": [
                    { "plan": "A", "places": [
                      { "placeId": "b", "custom": null, "stayMin": 1440, "optional": true,
                        "travel": { "mode": "WALK", "min": 0, "source": "manual" }, "returnTravel": null },
                      { "placeId": "a", "custom": null, "stayMin": null, "optional": false, "travel": null, "returnTravel": null } ] },
                    { "plan": "C", "places": [
                      { "placeId": null, "custom": { "name": "다른 곳", "lat": 0, "lng": 0 }, "stayMin": null, "optional": false,
                        "travel": null, "returnTravel": null } ] } ],
                  "spare": [ { "placeId": "c", "custom": null, "stayMin": 30, "optional": true, "travel": null, "returnTravel": null } ] },
                { "startTime": null, "endTime": "23:59", "lodging": { "placeId": null, "custom": { "name": "친구 집", "lat": 35, "lng": 139 } },
                  "plan": "A", "otherPlans": [], "spare": [] },
                { "startTime": null, "endTime": null, "lodging": null, "plan": "A", "otherPlans": [], "spare": [] }
              ]
            }
            """;

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired Hashids hashids;
    @Autowired JdbcTemplate db;
    @Autowired ExpiredDataCleanup cleanup;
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
    void loginAndRegisterPlaces() throws Exception {
        accessToken = null;
        email = UUID.randomUUID() + "@example.invalid";
        accessToken = ok(send(post("/api/v1/auth/register"), Map.of("email", email, "password", "synthetic-pass",
                "nickname", "tester", "over14", true, "termsAgreed", true))).get("access_token").asText();
        for (String id : new String[] { "a", "b", "c", "hotel" }) {
            ok(send(post("/api/place"), Map.of("googlePlaceId", id)));
        }
    }

    @AfterEach
    void neverCallsGoogle() {
        verifyNoInteractions(googlePlaces);
    }

    @Test
    void 저장한_모든_값을_그대로_돌려준다() throws Exception {
        String route = create(trip());

        assertSaved(route, trip());
        assertThat(detail(route).at("/places/0/0/id").isIntegralNumber()).isTrue();
        assertThat(detail(route).at("/places/0/1/orderIndex").asInt()).isEqualTo(2);
    }

    @Test
    void 고치고_다시_저장해도_보낸_것과_같다() throws Exception {
        String route = create(trip());
        ObjectNode edited = trip();
        ArrayNode first = (ArrayNode) edited.at("/places/0");
        ((ObjectNode) first.get(1)).putNull("returnTravel");
        first.insert(0, first.remove(1)); // 직접 찍은 장소를 앞으로
        day(edited, 0).put("plan", "A").put("startTime", "10:30").putNull("lodging");
        ((ObjectNode) day(edited, 0).at("/otherPlans/0")).put("plan", "B");
        day(edited, 1).putNull("endTime").putNull("lodging"); // 모두 기본값인 날
        day(edited, 2).put("startTime", "08:00");

        assertThat(update(route, edited).getStatus()).isEqualTo(200);
        assertSaved(route, edited);
        assertThat(update(route, trip()).getStatus()).isEqualTo(200);
        assertSaved(route, trip());
    }

    @Test
    void 새_값이_없는_요청은_A안_하나와_빈_값으로_읽힌다() throws Exception {
        String route = create(plain("a", "b"));

        JsonNode saved = detail(route);
        assertThat(saved.path("days")).hasSize(2);
        assertThat(saved.at("/days/0")).isEqualTo(json.readTree(
                "{\"startTime\":null,\"endTime\":null,\"lodging\":null,\"plan\":\"A\",\"otherPlans\":[],\"spare\":[]}"));
        assertThat(withoutIds(saved.at("/places/0/0"))).isEqualTo(json.readTree("{\"placeId\":\"a\",\"custom\":null,"
                + "\"stayMin\":null,\"optional\":false,\"travel\":null,\"returnTravel\":null}"));
    }

    @Test
    void 장소가_없는_안도_고른_안이든_아니든_남는다() throws Exception {
        String route = create(withEmptyPlans());
        assertSaved(route, withEmptyPlans());

        ObjectNode onlyPlaces = withEmptyPlans();
        onlyPlaces.remove("days");
        assertThat(update(route, onlyPlaces).getStatus()).isEqualTo(200);
        assertSaved(route, withEmptyPlans());

        assertThat(update(route, trip()).getStatus()).isEqualTo(200);
        assertSaved(route, trip());
        assertThat(update(route, withEmptyPlans()).getStatus()).isEqualTo(200);
        assertSaved(route, withEmptyPlans());
    }

    /** 1일차는 고른 B안과 C안이, 다른 값이 없는 3일차는 B안이 비어 있습니다. */
    private static ObjectNode withEmptyPlans() {
        ObjectNode body = trip();
        ((ArrayNode) body.at("/places/0")).removeAll();
        ((ArrayNode) body.at("/days/0/otherPlans/1/places")).removeAll();
        ((ArrayNode) body.at("/days/2/otherPlans")).addObject().put("plan", "B").putArray("places");
        return body;
    }

    @Test
    void days가_없는_수정은_고른_안의_장소만_바꾼다() throws Exception {
        String route = create(trip());
        ObjectNode edited = trip();
        edited.remove("days");
        ((ArrayNode) edited.at("/places/0")).remove(0);

        assertThat(update(route, edited).getStatus()).isEqualTo(200);

        ObjectNode expected = trip();
        expected.set("places", edited.get("places"));
        assertSaved(route, expected);
    }

    @Test
    void days_없이_기간을_줄이면_없어진_날의_값과_마지막_날의_숙소만_지운다() throws Exception {
        String route = create(trip());
        ObjectNode shorter = trip();
        shorter.remove("days");
        shorter.put("endDate", "2026-12-29");
        ((ArrayNode) shorter.get("places")).remove(2);

        assertThat(update(route, shorter).getStatus()).isEqualTo(200);

        ObjectNode expected = trip();
        expected.put("endDate", "2026-12-29");
        ((ArrayNode) expected.get("places")).remove(2);
        ((ArrayNode) expected.get("days")).remove(2);
        day(expected, 1).putNull("lodging");
        assertSaved(route, expected);
    }

    @Test
    void 장소가_없어도_다른_안이나_시각이_저장된_날이_빠지면_거절한다() throws Exception {
        for (Consumer<ObjectNode> fill : java.util.List.<Consumer<ObjectNode>>of(
                last -> last.put("startTime", "08:00"),
                last -> ((ArrayNode) last.get("otherPlans")).addObject().put("plan", "B").putArray("places"),
                last -> last.set("spare", trip().at("/days/0/spare")))) {
            ObjectNode body = trip();
            ((ArrayNode) body.at("/places/2")).removeAll();
            fill.accept(day(body, 2));
            String route = create(body);
            ObjectNode missing = body.deepCopy();
            missing.remove("days");
            ((ArrayNode) missing.get("places")).remove(2);

            assertThat(update(route, missing).getStatus()).isEqualTo(400);
            assertSaved(route, body);
        }
    }

    @Test
    void 응답을_잃고_다시_보낸_수정은_새_값까지_같을_때만_받아들인다() throws Exception {
        String route = create(trip());
        ObjectNode edited = trip();
        edited.put("editVersion", detail(route).path("editVersion").asLong());
        day(edited, 0).put("startTime", "07:00");

        assertThat(update(route, edited).getStatus()).isEqualTo(200);
        assertThat(update(route, edited).getStatus()).isEqualTo(200);
        for (Consumer<ObjectNode> change : changes()) {
            ObjectNode other = edited.deepCopy();
            change.accept(other);
            assertThat(update(route, other).getStatus()).isEqualTo(409);
        }
        assertSaved(route, edited);
    }

    @Test
    void 같은_키로_새_값만_달라도_다른_내용으로_본다() throws Exception {
        String key = UUID.randomUUID().toString();
        long first = ok(send(post("/api/route").header("Idempotency-Key", key), trip())).asLong();

        assertThat(ok(send(post("/api/route").header("Idempotency-Key", key), trip())).asLong()).isEqualTo(first);
        for (Consumer<ObjectNode> change : changes()) {
            ObjectNode other = trip();
            change.accept(other);
            assertThat(send(post("/api/route").header("Idempotency-Key", key), other).getStatus()).isEqualTo(409);
        }
    }

    /** 저장되는 새 값을 하나씩만 바꿉니다. */
    private static java.util.List<Consumer<ObjectNode>> changes() {
        return java.util.List.of(
                body -> ((ObjectNode) body.at("/places/0/0")).put("stayMin", 61),
                body -> ((ObjectNode) body.at("/places/0/0")).put("optional", true),
                body -> ((ObjectNode) body.at("/places/0/0/travel")).put("min", 58),
                body -> ((ObjectNode) body.at("/places/0/0/travel")).put("mode", "BUS"),
                body -> ((ObjectNode) body.at("/places/0/0/travel")).put("source", "manual"),
                body -> ((ObjectNode) body.at("/places/0/1")).putNull("returnTravel"),
                body -> ((ObjectNode) body.at("/places/0/1/custom")).put("name", "다른 이름"),
                body -> ((ObjectNode) body.at("/places/0/1/custom")).put("lat", 35.2),
                body -> ((ObjectNode) body.at("/places/0/1/custom")).put("lng", 138.8),
                body -> day(body, 0).put("startTime", "09:01"),
                body -> day(body, 0).put("endTime", "18:01"),
                body -> day(body, 0).putNull("lodging"),
                body -> ((ObjectNode) body.at("/days/1/lodging/custom")).put("name", "다른 집"),
                body -> day(body, 1).put("plan", "B"),
                body -> ((ArrayNode) day(body, 2).get("otherPlans")).addObject().put("plan", "B").putArray("places"),
                body -> ((ObjectNode) body.at("/days/0/otherPlans/0/places/0")).put("placeId", "c"),
                body -> ((ArrayNode) body.at("/days/0/spare")).removeAll());
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("invalid")
    void 잘못된_값은_이유를_알리고_저장하지_않는다(String name, Consumer<ObjectNode> spoil) throws Exception {
        String route = create(trip());
        int routes = db.queryForObject("SELECT COUNT(*) FROM route", Integer.class);
        ObjectNode body = trip();
        spoil.accept(body);

        for (MockHttpServletResponse response : new MockHttpServletResponse[] {
                send(post("/api/route"), body), update(route, body) }) {
            assertThat(response.getStatus()).isEqualTo(400);
            JsonNode error = json.readTree(response.getContentAsByteArray());
            assertThat(error.path("code").asText()).isEqualTo("INVALID_REQUEST");
            assertThat(error.path("message").asText()).containsPattern("[가-힣]");
        }
        assertThat(db.queryForObject("SELECT COUNT(*) FROM route", Integer.class)).isEqualTo(routes);
        assertSaved(route, trip());
    }

    static Stream<Arguments> invalid() {
        return Stream.of(
                bad("장소 정보가 없음", b -> place(b, 0).putNull("placeId")),
                bad("Google 장소이면서 직접 찍은 장소", b -> place(b, 1).put("placeId", "a")),
                bad("빈 장소", b -> ((ArrayNode) b.at("/places/0")).insertNull(0)),
                bad("빈 날", b -> ((ArrayNode) b.get("places")).setNull(1)),
                bad("이름 없음", b -> custom(b).putNull("name")),
                bad("빈 이름", b -> custom(b).put("name", "  ")),
                bad("긴 이름", b -> custom(b).put("name", "가".repeat(101))),
                bad("위도 없음", b -> custom(b).putNull("lat")),
                bad("위도 범위", b -> custom(b).put("lat", 90.1)),
                bad("경도 범위", b -> custom(b).put("lng", -180.1)),
                bad("숫자가 아닌 좌표", b -> custom(b).put("lng", "NaN")),
                bad("머무는 시간이 음수", b -> place(b, 0).put("stayMin", -1)),
                bad("머무는 시간이 하루 초과", b -> place(b, 0).put("stayMin", 1441)),
                bad("모르는 이동 수단", b -> travel(b).put("mode", "PLANE")),
                bad("이동 수단 없음", b -> travel(b).putNull("mode")),
                bad("이동 시간 범위", b -> travel(b).put("min", 1441)),
                bad("Google에서 받은 이동 시간", b -> travel(b).put("source", "google")),
                bad("출처 없는 이동 시간", b -> travel(b).putNull("source")),
                bad("시간 없는 출처", b -> travel(b).putNull("min")),
                bad("마지막이 아닌 장소의 돌아가는 이동", b -> place(b, 0).set("returnTravel", place(b, 1).get("returnTravel"))),
                bad("days 개수", b -> ((ArrayNode) b.get("days")).remove(2)),
                bad("빈 날 정보", b -> ((ArrayNode) b.get("days")).setNull(1)),
                bad("시각 모양", b -> day(b, 0).put("startTime", "9:00")),
                bad("없는 시각", b -> day(b, 0).put("endTime", "24:00")),
                bad("숙소 정보가 없음", b -> ((ObjectNode) b.at("/days/0/lodging")).putNull("placeId")),
                bad("마지막 날의 숙소", b -> day(b, 2).set("lodging", b.at("/days/0/lodging"))),
                bad("모르는 안", b -> day(b, 0).put("plan", "D")),
                bad("spare와 헷갈리는 안", b -> day(b, 0).put("plan", "S")),
                bad("겹치는 안", b -> day(b, 0).put("plan", "A")),
                bad("다른 안끼리 겹침", b -> ((ObjectNode) b.at("/days/0/otherPlans/1")).put("plan", "A")),
                bad("다른 안의 잘못된 장소", b -> ((ObjectNode) b.at("/days/0/otherPlans/0/places/0")).put("stayMin", -1)),
                bad("spare의 잘못된 장소", b -> ((ObjectNode) b.at("/days/0/spare/0")).putNull("placeId")),
                bad("256자 장소 ID", b -> place(b, 0).put("placeId", "a".repeat(256))),
                bad("31일", b -> addEmptyDays(b, 28)),
                bad("다른 안과 spare까지 501곳", b -> fillTo(b, 501)));
    }

    private static Arguments bad(String name, Consumer<ObjectNode> spoil) {
        return Arguments.of(name, spoil);
    }

    @Test
    void 날짜_30일과_장소_500곳까지_저장한다() throws Exception {
        ObjectNode body = trip();
        addEmptyDays(body, 27);
        fillTo(body, 500);

        String route = create(body);

        assertSaved(route, body);
        assertThat(update(route, body).getStatus()).isEqualTo(200);
    }

    /** 상한이 생기기 전에 저장한 일정입니다. */
    @Test
    void 상한을_넘게_저장된_일정도_열고_공개하고_지운다() throws Exception {
        String route = create(plain("a", "b"));
        long id = hashids.decode(route)[0];
        db.update("UPDATE route SET total_days = 40 WHERE id = ?", id);
        for (int order = 2; order <= 600; order++) {
            db.update("INSERT INTO route_place (route_id, place_id, day_index, order_index, plan, is_optional) "
                    + "SELECT route_id, place_id, 40, ?, plan, is_optional FROM route_place WHERE route_id = ? AND day_index = 1",
                    order, id);
        }

        JsonNode saved = detail(route);

        assertThat(saved.path("places")).hasSize(40);
        assertThat(saved.at("/places/39")).hasSize(599);
        ok(send(patch("/api/route/" + route + "/visibility"), Map.of("isPublic", true)));
        assertThat(send(delete("/api/route/" + route), null).getStatus()).isEqualTo(200);
    }

    @Test
    void 목록의_대표_장소는_고른_안의_첫_Google_장소다() throws Exception {
        ObjectNode body = trip(); // 고른 안은 B. A안의 첫 장소는 b
        ArrayNode first = (ArrayNode) body.at("/places/0");
        ((ObjectNode) first.get(1)).putNull("returnTravel");
        first.insert(0, first.remove(1)); // 직접 찍은 장소에는 사진이 없다
        create(body);
        ObjectNode onlyCustom = trip();
        ((ArrayNode) onlyCustom.at("/places/0")).remove(0);
        ((ArrayNode) onlyCustom.at("/places/2")).removeAll();
        create(onlyCustom);

        JsonNode list = ok(send(get("/api/user/routes"), null));

        assertThat(list).hasSize(2);
        assertThat(list.at("/0/mainPlaceGoogleId").asText()).isEqualTo("a");
        assertThat(list.at("/1/mainPlaceGoogleId").isNull()).isTrue();
    }

    @Test
    void 일정을_지우거나_탈퇴_기한이_지나면_날짜별_값도_지우고_숙소로_쓴_장소는_남긴다() throws Exception {
        String deleted = create(trip());
        String left = create(trip());
        assertThat(days(deleted)).isEqualTo(2); // 모두 기본값인 마지막 날은 줄이 없다

        assertThat(send(delete("/api/route/" + deleted), null).getStatus()).isEqualTo(200);
        assertThat(days(deleted)).isZero();
        assertThat(days(left)).isEqualTo(2);

        ok(send(post("/api/user/delete"), Map.of("password", "synthetic-pass")));
        db.update("UPDATE travel_user SET deletedate = ? WHERE email = ?", LocalDate.now().minusDays(9), email);
        cleanup.removeWithdrawn();

        assertThat(db.queryForObject("SELECT COUNT(*) FROM travel_user WHERE email = ?", Integer.class, email)).isZero();
        assertThat(days(left)).isZero();
        assertThat(db.queryForObject("SELECT COUNT(*) FROM place WHERE google_place_id = 'hotel'", Integer.class)).isOne();
    }

    // ---------------------------------------------------------------- 도우미

    private int days(String route) {
        return db.queryForObject("SELECT COUNT(*) FROM route_day WHERE route_id = ?", Integer.class, hashids.decode(route)[0]);
    }

    private static ObjectNode trip() {
        try {
            return (ObjectNode) new ObjectMapper().readTree(TRIP);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private ObjectNode plain(String... placePerDay) {
        ObjectNode body = json.createObjectNode().put("title", "합성").put("startDate", "2026-12-28").put("endDate", "2026-12-29");
        ArrayNode places = body.putArray("places");
        for (String id : placePerDay) {
            places.addArray().addObject().put("placeId", id).put("placeName", "이름").put("lat", 37.5).put("lng", 127);
        }
        return body;
    }

    private static void addEmptyDays(ObjectNode body, int count) {
        for (int i = 0; i < count; i++) {
            ((ArrayNode) body.get("places")).addArray();
            ((ArrayNode) body.get("days")).addObject().putNull("startTime").putNull("endTime").putNull("lodging")
                    .put("plan", "A").putArray("otherPlans");
            day(body, body.get("days").size() - 1).putArray("spare");
        }
    }

    /** 고른 안, 다른 안, spare에 나눠 담아 장소를 모두 합쳐 total곳으로 만듭니다. */
    private static void fillTo(ObjectNode body, int total) {
        ArrayNode[] lists = { (ArrayNode) body.at("/places/1"), (ArrayNode) body.at("/days/0/otherPlans/0/places"),
                (ArrayNode) body.at("/days/0/spare") };
        for (int count = 7; count < total; count++) { // trip()에는 7곳이 있다
            lists[count % lists.length].add(body.at("/days/0/spare/0").deepCopy());
        }
    }

    private static ObjectNode day(ObjectNode body, int index) {
        return (ObjectNode) body.at("/days/" + index);
    }

    private static ObjectNode place(ObjectNode body, int index) {
        return (ObjectNode) body.at("/places/0/" + index);
    }

    private static ObjectNode custom(ObjectNode body) {
        return (ObjectNode) body.at("/places/0/1/custom");
    }

    private static ObjectNode travel(ObjectNode body) {
        return (ObjectNode) body.at("/places/0/0/travel");
    }

    private String create(ObjectNode body) throws Exception {
        return hashids.encode(ok(send(post("/api/route"), body)).asLong());
    }

    private MockHttpServletResponse update(String route, ObjectNode body) throws Exception {
        return send(put("/api/route/" + route), body);
    }

    private JsonNode detail(String route) throws Exception {
        return ok(send(get("/api/route/" + route), null));
    }

    private void assertSaved(String route, ObjectNode expected) throws Exception {
        JsonNode saved = detail(route);
        for (String field : new String[] { "title", "startDate", "endDate" }) {
            assertThat(saved.get(field)).isEqualTo(expected.get(field));
        }
        assertThat(text(withoutIds(saved.get("places")))).isEqualTo(text(expected.get("places")));
        assertThat(text(withoutIds(saved.get("days")))).isEqualTo(text(expected.get("days")));
    }

    /** 숫자 표기(35와 35.0)와 항목 순서는 비교하지 않습니다. */
    private String text(JsonNode node) throws Exception {
        if (node.isObject()) {
            StringBuilder out = new StringBuilder("{");
            java.util.TreeSet<String> names = new java.util.TreeSet<>();
            node.fieldNames().forEachRemaining(names::add);
            for (String name : names) {
                out.append(name).append('=').append(text(node.get(name))).append(' ');
            }
            return out.append('}').toString();
        }
        if (node.isArray()) {
            StringBuilder out = new StringBuilder("[");
            for (JsonNode item : node) {
                out.append(text(item)).append(' ');
            }
            return out.append(']').toString();
        }
        return node.isNumber() ? String.valueOf(node.asDouble()) : node.toString();
    }

    /** 응답을 요청 모양으로 바꿉니다: googlePlaceId는 placeId로, 번호와 순서는 뺍니다. */
    private JsonNode withoutIds(JsonNode node) {
        node.forEach(this::withoutIds);
        if (node instanceof ObjectNode object && object.has("googlePlaceId")) {
            object.set("placeId", object.remove("googlePlaceId"));
            object.remove("id");
            object.remove("orderIndex");
        }
        return node;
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

    private JsonNode ok(MockHttpServletResponse response) throws Exception {
        assertThat(response.getStatus()).isEqualTo(200);
        return json.readTree(response.getContentAsByteArray());
    }
}
