package com.example.project.route;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.hashids.Hashids;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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

/**
 * 여러 날 일정을 수정할 때 뒤 날짜가 조용히 사라지지 않는지 HTTP 경계에서 확인합니다.
 * 실제 인증 필터·컨트롤러·서비스·JPA와 메모리 H2를 쓰고, Google 호출만 막습니다.
 */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:routedays;MODE=Oracle;DB_CLOSE_DELAY=-1",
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
class RouteDayPreservationTest {

    private static final String START = "2026-12-01";
    private static final String DAY_3 = "2026-12-03";
    private static final String DAY_4 = "2026-12-04";
    private static final String DAY_5 = "2026-12-05";

    /** 3일차는 비어 있고 4·5일차에 장소가 있는 5일, 6장소 일정. */
    private static final List<List<String>> FIVE_DAYS = List.of(
            List.of("경복궁", "북촌"), List.of("남산"), List.of(), List.of("성수", "서울숲"), List.of("잠실"));

    private static final List<List<String>> THREE_DAYS = FIVE_DAYS.subList(0, 3);

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired Hashids hashids;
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
    void loginAndRegisterPlaces() throws Exception {
        String email = UUID.randomUUID() + "@example.invalid";
        String password = UUID.randomUUID().toString();
        ok(send(post("/api/v1/auth/register"), Map.of("email", email, "password", password,
                "nickname", "tester", "over14", true, "termsAgreed", true)));
        accessToken = ok(send(post("/api/v1/auth/authenticate"), Map.of("email", email, "password", password)))
                .get("access_token").asText();
        for (List<String> day : FIVE_DAYS) {
            for (String name : day) {
                ok(send(post("/api/place"), Map.of("googlePlaceId", placeId(name), "name", name,
                        "formattedAddress", "서울 " + name, "lat", 37.5, "lng", 127.0, "types", List.of("park"),
                        "photoReferences", List.of(), "htmlAttributions", List.of())));
            }
        }
    }

    @AfterEach
    void neverCallsGoogle() {
        verifyNoInteractions(googlePlaces);
    }

    @Test
    void 첫날만_고치면_빈_날과_뒤_날짜의_장소_순서와_종료일이_그대로다() throws Exception {
        String route = create(DAY_5, FIVE_DAYS);
        assertSaved(route, "가을 서울 여행", DAY_5, FIVE_DAYS);

        List<List<String>> edited = new ArrayList<>(FIVE_DAYS);
        edited.set(0, List.of("북촌", "경복궁"));
        assertThat(update(route, DAY_5, edited).getStatus()).isEqualTo(200);

        assertSaved(route, "고친 여행", DAY_5, edited);
    }

    @Test
    void 기간은_5일인데_3일치만_보내면_거절하고_기존_일정을_그대로_둔다() throws Exception {
        String route = create(DAY_5, FIVE_DAYS);

        MockHttpServletResponse response = update(route, DAY_5, FIVE_DAYS.subList(0, 3));

        assertThat(response.getStatus()).isEqualTo(400);
        assertThat(json.readTree(response.getContentAsByteArray()).path("success").asBoolean(true)).isFalse();
        assertSaved(route, "가을 서울 여행", DAY_5, FIVE_DAYS);
    }

    @Test
    void 줄인_기간_안의_날이_빠져도_거절한다() throws Exception {
        String route = create(DAY_5, FIVE_DAYS);

        assertThat(update(route, DAY_4, FIVE_DAYS.subList(0, 3)).getStatus()).isEqualTo(400);

        assertSaved(route, "가을 서울 여행", DAY_5, FIVE_DAYS);
    }

    @Test
    void 기간까지_3일로_줄인_요청은_저장된다() throws Exception {
        String route = create(DAY_5, FIVE_DAYS);

        assertThat(update(route, DAY_3, FIVE_DAYS.subList(0, 3)).getStatus()).isEqualTo(200);

        assertSaved(route, "고친 여행", DAY_3, FIVE_DAYS.subList(0, 3));
    }

    @Test
    void 뒤_날짜를_빈_배열로_보내면_장소를_비운다() throws Exception {
        String route = create(DAY_5, FIVE_DAYS);
        List<List<String>> cleared = List.of(FIVE_DAYS.get(0), FIVE_DAYS.get(1), List.of(), List.of(), List.of());

        assertThat(update(route, DAY_5, cleared).getStatus()).isEqualTo(200);

        assertSaved(route, "고친 여행", DAY_5, cleared);
    }

    @Test
    void 빠진_날에_저장된_장소가_없으면_기존처럼_저장된다() throws Exception {
        List<List<String>> lastDayEmpty = new ArrayList<>(FIVE_DAYS);
        lastDayEmpty.set(4, List.of());
        String route = create(DAY_5, lastDayEmpty);

        assertThat(update(route, DAY_5, FIVE_DAYS.subList(0, 4)).getStatus()).isEqualTo(200);

        assertSaved(route, "고친 여행", DAY_5, FIVE_DAYS.subList(0, 4));
    }

    @Test
    void 다른_창에서_먼저_고친_일정은_덮어쓰지_않고_버전을_빼면_덮어쓴다() throws Exception {
        String route = create(DAY_3, THREE_DAYS);
        long opened = editVersion(route); // 두 창이 같은 내용을 열었다
        List<List<String>> first = List.of(List.of("북촌"), List.of("남산"), List.of());
        List<List<String>> second = List.of(List.of("경복궁"), List.of(), List.of("성수"));

        assertThat(updateOpened(route, opened, first).getStatus()).isEqualTo(200);
        assertThat(editVersion(route)).isNotEqualTo(opened);
        MockHttpServletResponse late = updateOpened(route, opened, second);

        assertThat(late.getStatus()).isEqualTo(409);
        assertThat(json.readTree(late.getContentAsByteArray()).path("code").asText()).isEqualTo("ROUTE_EDIT_CONFLICT");
        assertSaved(route, "고친 여행", DAY_3, first);

        assertThat(updateOpened(route, null, second).getStatus()).isEqualTo(200);
        assertSaved(route, "고친 여행", DAY_3, second);
    }

    @Test
    void 저장한_뒤_응답을_잃고_같은_내용을_다시_보내면_충돌이_아니다() throws Exception {
        String route = create(DAY_3, THREE_DAYS);
        long opened = editVersion(route);
        List<List<String>> edited = List.of(List.of("북촌", "경복궁"), List.of(), List.of("성수"));

        assertThat(updateOpened(route, opened, edited).getStatus()).isEqualTo(200);
        assertThat(updateOpened(route, opened, edited).getStatus()).isEqualTo(200);

        assertSaved(route, "고친 여행", DAY_3, edited);
    }

    @Test
    void 공개_여부를_바꾸는_것은_일정_수정과_충돌하지_않는다() throws Exception {
        String route = create(DAY_3, THREE_DAYS);
        long opened = editVersion(route);
        ok(send(patch("/api/route/" + route + "/visibility"), Map.of("isPublic", true)));

        assertThat(updateOpened(route, opened, THREE_DAYS).getStatus()).isEqualTo(200);
    }

    @Test
    void 두_창이_동시에_저장해도_하나만_저장되고_장소가_섞이지_않는다() throws Exception {
        for (int round = 0; round < 5; round++) {
            String route = create(DAY_3, THREE_DAYS);
            long opened = editVersion(route);
            List<List<List<String>>> edits = List.of(
                    List.of(List.of("북촌", "남산"), List.of(), List.of()), List.of(List.of(), List.of("성수", "잠실"), List.of()));
            CountDownLatch start = new CountDownLatch(1);
            ExecutorService windows = Executors.newFixedThreadPool(2);
            try {
                List<Future<Integer>> results = new ArrayList<>();
                for (List<List<String>> edit : edits) {
                    results.add(windows.submit(() -> {
                        start.await();
                        return updateOpened(route, opened, edit).getStatus();
                    }));
                }
                start.countDown();
                int winner = results.get(0).get() == 200 ? 0 : 1;
                assertThat(results.get(winner).get()).isEqualTo(200);
                assertThat(results.get(1 - winner).get()).isEqualTo(409);
                assertSaved(route, "고친 여행", DAY_3, edits.get(winner));
            } finally {
                windows.shutdownNow();
            }
        }
    }

    /** Google 정책상 장소 ID 말고는 저장할 수 없습니다. 화면은 장소 ID로 나머지를 새로 받습니다. */
    @Test
    void 장소_내용을_보내도_돌려주지_않고_목록은_첫_장소의_ID를_준다() throws Exception {
        String photo = "places/synthetic-창덕궁/photos/1";
        JsonNode place = ok(send(post("/api/place"), Map.of("googlePlaceId", placeId("창덕궁"), "name", "창덕궁",
                "lat", 37.5, "lng", 127.0, "types", List.of("park"),
                "photoReferences", List.of(photo), "htmlAttributions", List.of("<a>사진가</a>"))));
        String route = create(START, List.of(List.of("창덕궁", "북촌")));
        JsonNode detail = ok(mvc.perform(get("/api/route/" + route)
                .header("Authorization", "Bearer " + accessToken)).andReturn().getResponse());
        JsonNode list = ok(mvc.perform(get("/api/route/member/" + hashids.encode(detail.path("memberId").asLong()))
                .header("Authorization", "Bearer " + accessToken)).andReturn().getResponse());

        for (JsonNode body : List.of(place, detail, list)) {
            assertThat(body.findValue("photoReferences")).isNull();
            assertThat(body.findValue("htmlAttributions")).isNull();
            assertThat(body.findValue("photoUrl")).isNull();
            assertThat(body.toString()).doesNotContain(photo);
            for (String field : List.of("name", "formattedAddress", "lat", "lng", "rating", "types", "mainPlaceName")) {
                assertThat(body.findValue(field)).as(field).isNull();
            }
        }
        assertThat(list.path(0).path("mainPlaceGoogleId").asText()).isEqualTo(placeId("창덕궁"));
    }

    /** 줄이려는 뜻을 날짜로 확인할 수 없는데 뒤 날짜의 장소가 빠진 요청. 빈 칸은 날짜 없음(null)입니다. */
    @ParameterizedTest(name = "{0}")
    @CsvSource({
            "날짜를 모두 빠뜨림,             2026-12-01, 2026-12-05, , , 3",
            "시작일만 빠뜨림,                2026-12-01, 2026-12-05, , 2026-12-03, 3",
            "종료일만 빠뜨림,                2026-12-01, 2026-12-05, 2026-12-01, , 3",
            "종료일이 시작일보다 빠름,       2026-12-01, 2026-12-05, 2026-12-05, 2026-12-01, 3",
            "날짜 없는 일정에 날짜 없이 보냄, , , , , 3",
            "장소가 기간을 넘는 일정에 같은 기간, 2026-12-01, 2026-12-03, 2026-12-01, 2026-12-03, 3",
            "장소가 기간을 넘는 일정에 늘린 기간, 2026-12-01, 2026-12-03, 2026-12-01, 2026-12-04, 4",
    })
    void 단축_의도를_알_수_없으면_장소를_잃기_전에_거절한다(String name, String savedStart, String savedEnd,
            String start, String end, int sentDays) throws Exception {
        String route = create(savedStart, savedEnd, FIVE_DAYS);

        MockHttpServletResponse response = update(route, start, end, FIVE_DAYS.subList(0, sentDays));

        assertThat(response.getStatus()).isEqualTo(400);
        assertThat(json.readTree(response.getContentAsByteArray()).path("success").asBoolean(true)).isFalse();
        assertSaved(route, "가을 서울 여행", savedStart, savedEnd, FIVE_DAYS);
    }

    /** 장소를 잃지 않거나, 유효한 날짜로 줄인 것이 분명한 요청은 날짜가 없거나 어긋나도 기존처럼 저장됩니다. */
    @ParameterizedTest(name = "{0}")
    @CsvSource({
            "날짜 없는 일정에 모든 날을 보냄,    5, , , , , 5",
            "날짜를 빠뜨려도 모든 날을 보냄,      5, 2026-12-01, 2026-12-05, , , 5",
            "날짜가 거꾸로여도 모든 날을 보냄,    5, 2026-12-01, 2026-12-05, 2026-12-05, 2026-12-01, 5",
            "장소가 기간을 넘어도 모든 날을 보냄, 5, 2026-12-01, 2026-12-03, 2026-12-01, 2026-12-03, 5",
            "날짜 없이 빈 마지막 날만 빠뜨림,     4, 2026-12-01, 2026-12-05, , , 4",
            "시작일을 늦춰 3일로 줄임,            5, 2026-12-01, 2026-12-05, 2026-12-03, 2026-12-05, 3",
            "날짜 없는 일정을 3일로 정함,         5, , , 2026-12-01, 2026-12-03, 3",
    })
    void 장소를_잃지_않거나_분명히_줄인_요청은_저장된다(String name, int filledDays, String savedStart, String savedEnd,
            String start, String end, int sentDays) throws Exception {
        List<List<String>> saved = new ArrayList<>(FIVE_DAYS.subList(0, filledDays));
        while (saved.size() < 5) {
            saved.add(List.of());
        }
        String route = create(savedStart, savedEnd, saved);

        assertThat(update(route, start, end, saved.subList(0, sentDays)).getStatus()).isEqualTo(200);

        assertSaved(route, "고친 여행", start, end, saved.subList(0, sentDays));
    }

    private String create(String endDate, List<List<String>> days) throws Exception {
        return create(START, endDate, days);
    }

    private String create(String startDate, String endDate, List<List<String>> days) throws Exception {
        long id = ok(send(post("/api/route"), routeBody("가을 서울 여행", startDate, endDate, days))).asLong();
        return hashids.encode(id);
    }

    private MockHttpServletResponse update(String route, String endDate, List<List<String>> days) throws Exception {
        return update(route, START, endDate, days);
    }

    private MockHttpServletResponse update(String route, String startDate, String endDate, List<List<String>> days)
            throws Exception {
        return send(put("/api/route/" + route), routeBody("고친 여행", startDate, endDate, days));
    }

    /** 화면이 일정을 열 때 받은 버전을 함께 보내는 수정. version이 null이면 확인 없이 덮어씁니다. */
    private MockHttpServletResponse updateOpened(String route, Long version, List<List<String>> days) throws Exception {
        Map<String, Object> body = routeBody("고친 여행", START, DAY_3, days);
        body.put("editVersion", version);
        return send(put("/api/route/" + route), body);
    }

    private long editVersion(String route) throws Exception {
        JsonNode version = ok(mvc.perform(get("/api/route/" + route)
                .header("Authorization", "Bearer " + accessToken)).andReturn().getResponse()).path("editVersion");
        assertThat(version.isIntegralNumber()).as("editVersion").isTrue();
        return version.asLong();
    }

    private static Map<String, Object> routeBody(String title, String startDate, String endDate,
            List<List<String>> days) {
        Map<String, Object> body = new HashMap<>();
        body.put("title", title);
        body.put("startDate", startDate);
        body.put("endDate", endDate);
        body.put("places", days.stream().map(day -> day.stream()
                .map(name -> Map.of("placeId", placeId(name), "placeName", name)).toList()).toList());
        return body;
    }

    private void assertSaved(String route, String title, String endDate, List<List<String>> days) throws Exception {
        assertSaved(route, title, START, endDate, days);
    }

    private void assertSaved(String route, String title, String startDate, String endDate, List<List<String>> days)
            throws Exception {
        JsonNode saved = ok(mvc.perform(get("/api/route/" + route)
                .header("Authorization", "Bearer " + accessToken)).andReturn().getResponse());
        assertThat(saved.path("title").asText()).isEqualTo(title);
        assertThat(saved.path("startDate").asText(null)).isEqualTo(startDate);
        assertThat(saved.path("endDate").asText(null)).isEqualTo(endDate);
        List<List<String>> names = new ArrayList<>();
        for (JsonNode day : saved.path("places")) {
            List<String> dayNames = new ArrayList<>();
            for (JsonNode place : day) {
                dayNames.add(place.path("googlePlaceId").asText().substring(placeId("").length()));
                assertThat(place.path("orderIndex").asInt()).isEqualTo(dayNames.size());
            }
            names.add(dayNames);
        }
        assertThat(names).isEqualTo(days);
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (accessToken != null) {
            request.header("Authorization", "Bearer " + accessToken);
        }
        return mvc.perform(request.contentType("application/json").content(json.writeValueAsBytes(body)))
                .andReturn().getResponse();
    }

    private JsonNode ok(MockHttpServletResponse response) throws Exception {
        assertThat(response.getStatus()).isEqualTo(200);
        return json.readTree(response.getContentAsByteArray());
    }

    private static String placeId(String name) {
        return "synthetic-" + name;
    }
}
