package com.example.project.route;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.stream.Stream;

import org.hashids.Hashids;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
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

import com.example.project.place.service.GooglePlacesClient;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import jakarta.persistence.EntityManagerFactory;

/**
 * 내 일정 목록이 homeDate 당일이나 전날에 끝난 일정에만 마지막 날이 끝나는 시각을 붙이는지 HTTP 경계에서 확인합니다.
 * 기준은 화면(lib/dayTime.js의 writtenEnd)과 같습니다. 실제 인증 필터·서비스·JPA와 메모리 H2를 쓰고, Google 호출만 막습니다.
 */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:lastdayend;MODE=Oracle;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa", "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.jpa.properties.hibernate.generate_statistics=true",
        "application.security.jwt.expiration=3600000",
        "application.security.jwt.refresh-token.expiration=86400000",
        "hashids.salt=test-only", "hashids.min-length=8",
        "google.maps.apiKey=offline", "google.places.api-key=offline",
        "app.ai-generation.internal-api-key=offline",
        "app.ai-generation.base-url=http://127.0.0.1:1"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE, printOnlyOnFailure = false)
class RouteLastDayEndTest {

    private static final String END = "lastDayEndMinute";

    /** 전날 숙소 없이 22:00에 시작해 60분, 이동 50분, 60분. 끝은 1320 + 170 = 1490(다음 날 00:50)입니다. */
    private static final String TRIP = """
            {
              "title": "합성 여행", "startDate": "2026-12-29", "endDate": "2026-12-30",
              "places": [
                [ { "placeId": "a", "stayMin": 30 } ],
                [ { "placeId": "a", "stayMin": 60 },
                  { "custom": { "name": "직접 찍은 곳", "lat": 35.1, "lng": 139.1 }, "stayMin": 60,
                    "travel": { "mode": "WALK", "min": 50, "source": "manual" } } ]
              ],
              "days": [
                { "startTime": "08:00", "endTime": "09:00", "plan": "A", "otherPlans": [], "spare": [] },
                { "startTime": "22:00", "plan": "A", "otherPlans": [], "spare": [] }
              ]
            }
            """;

    private record Member(int id, String token) { }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired Hashids hashids;
    @Autowired EntityManagerFactory emf;
    @MockBean GooglePlacesClient googlePlaces;

    private Member me;

    @DynamicPropertySource
    static void signingKey(DynamicPropertyRegistry registry) {
        byte[] bytes = new byte[48];
        new SecureRandom().nextBytes(bytes);
        String key = Base64.getEncoder().encodeToString(bytes);
        registry.add("application.security.jwt.secret-key", () -> key);
    }

    @BeforeEach
    void registerMember() throws Exception {
        me = register();
        for (String id : List.of("a", "b", "hotel")) {
            ok(send(post("/api/place"), me, Map.of("googlePlaceId", id)));
        }
    }

    @AfterEach
    void neverCallsGoogle() {
        verifyNoInteractions(googlePlaces);
    }

    // ---------------------------------------------------------------- 끝나는 시각

    static Stream<Arguments> written() {
        return Stream.of(
                end("이동과 체류를 모두 적었다", 1490, t -> { }),
                end("합을 알면 돌아갈 시각보다 합이 먼저다", 1490, t -> day(t, 1).put("endTime", "03:00")),
                end("직접 적은 0분", 1430, t -> stop(t, 1).put("stayMin", 0)),
                end("전날 숙소가 없으면 첫 장소까지 이동은 세지 않는다", 1490, t -> travel(stop(t, 0), "manual", 40)),
                end("전날 Google 숙소에서 오는 이동", 1530, t -> {
                    day(t, 0).putObject("lodging").put("placeId", "hotel");
                    travel(stop(t, 0), "manual", 40);
                }),
                end("전날 직접 찍은 숙소에서 오는 이동", 1530, t -> {
                    day(t, 0).putObject("lodging").putObject("custom").put("name", "친구 집").put("lat", 35).put("lng", 139);
                    travel(stop(t, 0), "manual", 40);
                }),
                end("마지막 장소의 돌아가는 이동은 세지 않는다", 1490, t -> stop(t, 1).putObject("returnTravel")
                        .put("mode", "BUS").put("min", 24).put("source", "manual")),
                end("이동이 비면 적어 둔 돌아갈 시각", 1530, t -> {
                    stop(t, 1).remove("travel");
                    day(t, 1).put("endTime", "01:30");
                }),
                end("같은 날 돌아갈 시각", 1410, t -> {
                    stop(t, 1).remove("travel");
                    day(t, 1).put("endTime", "23:30");
                }),
                end("시작과 같은 시각은 다음 날이 아니다", 1320, t -> {
                    stop(t, 1).remove("travel");
                    day(t, 1).put("endTime", "22:00");
                }),
                end("숙소에서 오는 이동이 비면 돌아갈 시각", 1530, t -> {
                    day(t, 0).putObject("lodging").put("placeId", "hotel");
                    day(t, 1).put("endTime", "01:30");
                }),
                end("하루 여행", 1490, t -> {
                    t.put("startDate", "2026-12-30");
                    ((ArrayNode) t.get("places")).remove(0);
                    ((ArrayNode) t.get("days")).remove(0);
                }),
                end("날짜보다 저장된 날이 많으면 종료일의 날로 센다", 1490, t -> {
                    ((ArrayNode) t.get("places")).addArray().addObject().put("placeId", "b").put("stayMin", 5);
                    ((ArrayNode) t.get("days")).addObject().put("startTime", "10:00");
                }),
                end("고른 B안만 센다", 610, t -> {
                    chooseB(t);
                    ((ArrayNode) t.at("/places/1")).addObject().put("placeId", "b").put("stayMin", 10);
                    ((ArrayNode) day(t, 1).withArray("spare")).addObject().put("placeId", "b").put("stayMin", 500);
                }));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("written")
    void 직접_적은_값으로_마지막_날의_끝을_안다(String name, int expected, Consumer<ObjectNode> change) throws Exception {
        create(me, change);

        assertThat(only("2026-12-31").path(END).isIntegralNumber()).isTrue();
        assertThat(only("2026-12-31").path(END).asInt()).isEqualTo(expected);
        assertThat(only("2026-12-30").path(END).asInt()).as("종료일 당일").isEqualTo(expected);
    }

    static Stream<Arguments> unknown() {
        return Stream.of(
                end("시작 시각이 없다", null, t -> day(t, 1).putNull("startTime").put("endTime", "01:30")),
                end("이동도 돌아갈 시각도 없다", null, t -> stop(t, 1).remove("travel")),
                end("수단만 골랐다", null, t -> travel(stop(t, 1), null, null)),
                end("받은 이동 시간은 쓰지 않는다", null, t -> travel(stop(t, 1), "transitous", 50)),
                end("머무는 시간의 기본값은 쓰지 않는다", null, t -> stop(t, 1).remove("stayMin")),
                end("숙소에서 오는 이동이 없다", null, t -> day(t, 0).putObject("lodging").put("placeId", "hotel")),
                end("마지막 날에 장소가 없다", null, t -> {
                    ((ArrayNode) t.at("/places/1")).removeAll();
                    day(t, 1).put("endTime", "01:30");
                }),
                end("고른 안이 비어 있다", null, t -> {
                    chooseB(t);
                    day(t, 1).put("endTime", "11:00");
                }),
                end("종료일에 해당하는 날이 저장되지 않았다", null, t -> t.put("startDate", "2026-12-28")),
                end("날짜별 값이 없는 예전 일정", null, t -> t.remove("days")),
                end("시작일이 없다", null, t -> t.putNull("startDate")));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("unknown")
    void 모르면_값을_넣지_않는다(String name, Integer none, Consumer<ObjectNode> change) throws Exception {
        create(me, change);
        create(me, t -> t.put("title", "아는 일정"));

        JsonNode list = list(me, "2026-12-31");
        assertThat(list).hasSize(2);
        assertThat(list.get(0).has(END)).isFalse();
        assertThat(list.get(1).path(END).asInt()).as("다른 일정의 값").isEqualTo(1490);
    }

    // ---------------------------------------------------------------- 날짜와 하위 호환

    @Test
    void 당일이나_전날에_끝난_일정에만_붙고_해를_넘겨도_같다() throws Exception {
        for (String endDate : List.of("2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02")) {
            create(me, t -> t.put("title", endDate).put("endDate", endDate)
                    .put("startDate", LocalDate.parse(endDate).minusDays(1).toString()));
        }
        create(me, t -> t.put("title", "종료일 없음").putNull("endDate"));

        assertThat(titlesWithEnd("2027-01-01")).containsExactly("2026-12-31", "2027-01-01");
        assertThat(titlesWithEnd("2026-12-28")).isEmpty();
        assertThat(titlesWithEnd("2027-01-04")).isEmpty();
        assertThat(list(me, "2027-01-01")).as("다른 일정도 목록에는 그대로 있다").hasSize(6);
    }

    @Test
    void homeDate가_없으면_응답이_글자까지_예전과_같다() throws Exception {
        create(me, t -> { });
        JsonNode item = list(me, null).get(0);

        MockHttpServletResponse response = send(get(listUrl(me)), me, null);

        assertThat(response.getContentAsString(StandardCharsets.UTF_8)).isEqualTo("[{\"routeId\":" + item.get("routeId")
                + ",\"title\":\"합성 여행\",\"startDate\":\"2026-12-29\",\"endDate\":\"2026-12-30\",\"totalDays\":2,"
                + "\"mainPlaceGoogleId\":\"a\"}]");
        assertThat(send(get(listUrl(me) + "?homeDate="), me, null).getContentAsString(StandardCharsets.UTF_8))
                .as("빈 값").isEqualTo(response.getContentAsString(StandardCharsets.UTF_8));
    }

    @Test
    void 다른_회원과_비로그인은_homeDate가_있어도_볼_수_없고_잘못된_날짜는_400이다() throws Exception {
        create(me, t -> { });
        String url = listUrl(me) + "?homeDate=";

        assertThat(send(get(url + "2026-12-31"), register(), null).getStatus()).isEqualTo(403);
        assertThat(send(get(url + "2026-12-31"), null, null).getStatus()).isEqualTo(401);
        for (String wrong : List.of("2026-02-30", "20261231", "today")) {
            assertThat(send(get(url + wrong), me, null).getStatus()).as(wrong).isEqualTo(400);
        }
    }

    // ---------------------------------------------------------------- 쿼리 수

    @ParameterizedTest
    @ValueSource(ints = { 1, 5, 30 })
    void 추가_쿼리는_일정_수와_관계없이_하나이고_해당하는_일정이_없으면_없다(int count) throws Exception {
        for (int i = 0; i < count; i++) {
            create(me, t -> day(t, 0).putObject("lodging").put("placeId", "hotel"));
        }
        long before = queries(null);

        assertThat(queries("2026-12-31")).isEqualTo(before + 1);
        assertThat(queries("2027-06-01")).as("해당하는 일정이 없음").isEqualTo(before);
    }

    private long queries(String homeDate) throws Exception {
        Statistics statistics = emf.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        list(me, homeDate);
        return statistics.getPrepareStatementCount();
    }

    // ---------------------------------------------------------------- 도우미

    private static Arguments end(String name, Integer expected, Consumer<ObjectNode> change) {
        return Arguments.of(name, expected, change);
    }

    private static ObjectNode day(ObjectNode trip, int day) {
        return (ObjectNode) trip.at("/days/" + day);
    }

    /** 마지막 날의 장소 */
    private static ObjectNode stop(ObjectNode trip, int index) {
        return (ObjectNode) trip.at("/places/1/" + index);
    }

    private static void travel(ObjectNode stop, String source, Integer min) {
        stop.putObject("travel").put("mode", "WALK").put("min", min).put("source", source);
    }

    /** 마지막 날의 장소를 A안으로 옮기고, 10:00에 시작하는 빈 B안을 고릅니다. */
    private static void chooseB(ObjectNode trip) {
        ArrayNode chosen = (ArrayNode) trip.at("/places/1");
        day(trip, 1).put("startTime", "10:00").put("plan", "B").withArray("otherPlans").addObject()
                .put("plan", "A").set("places", chosen.deepCopy());
        chosen.removeAll();
    }

    private void create(Member member, Consumer<ObjectNode> change) throws Exception {
        ObjectNode trip = (ObjectNode) json.readTree(TRIP);
        change.accept(trip);
        ok(send(post("/api/route"), member, trip));
    }

    private JsonNode only(String homeDate) throws Exception {
        JsonNode list = list(me, homeDate);
        assertThat(list).hasSize(1);
        return list.get(0);
    }

    private List<String> titlesWithEnd(String homeDate) throws Exception {
        List<String> titles = new ArrayList<>();
        for (JsonNode item : list(me, homeDate)) {
            if (item.has(END)) {
                titles.add(item.get("title").asText());
            }
        }
        return titles;
    }

    private JsonNode list(Member member, String homeDate) throws Exception {
        MockHttpServletRequestBuilder request = get(listUrl(member));
        if (homeDate != null) {
            request.param("homeDate", homeDate);
        }
        return ok(send(request, member, null));
    }

    /** 화면처럼 회원 번호를 인코딩해 보냅니다. */
    private String listUrl(Member member) {
        return "/api/route/member/" + hashids.encode(member.id());
    }

    private Member register() throws Exception {
        JsonNode body = ok(send(post("/api/v1/auth/register"), null, Map.of("email", UUID.randomUUID() + "@example.invalid",
                "password", "synthetic-pass", "nickname", "tester", "over14", true, "termsAgreed", true)));
        return new Member(body.get("user_id").asInt(), body.get("access_token").asText());
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, Member member, Object body) throws Exception {
        if (member != null) {
            request.header("Authorization", "Bearer " + member.token());
        }
        if (body != null) {
            request.contentType("application/json").content(json.writeValueAsBytes(body));
        }
        return mvc.perform(request).andReturn().getResponse();
    }

    private JsonNode ok(MockHttpServletResponse response) throws Exception {
        assertThat(response.getStatus()).as(response.getContentAsString(StandardCharsets.UTF_8)).isEqualTo(200);
        return json.readTree(response.getContentAsByteArray());
    }
}
