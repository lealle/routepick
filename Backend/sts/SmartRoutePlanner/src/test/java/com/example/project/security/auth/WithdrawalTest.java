package com.example.project.security.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.security.SecureRandom;
import java.time.LocalDate;
import java.time.ZoneId;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.example.project.global.cleanup.ExpiredDataCleanup;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** 탈퇴하면 3일 동안 복구할 수 있고, 그동안 다른 사람에게 보이지 않으며, 그 뒤에는 모두 지워지는지 확인합니다. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:withdrawal;MODE=Oracle;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=10000",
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
class WithdrawalTest {

    private static final String PASSWORD = "synthetic-pass";
    private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired ExpiredDataCleanup cleanup;
    @Autowired Hashids hashids;

    private record Account(String email, int id, String access) { }

    private Account leaver;
    private Account friend;
    private long leaverRoute;
    private long friendRoute;

    @DynamicPropertySource
    static void signingKey(DynamicPropertyRegistry registry) {
        byte[] bytes = new byte[48];
        new SecureRandom().nextBytes(bytes);
        String key = Base64.getEncoder().encodeToString(bytes);
        registry.add("application.security.jwt.secret-key", () -> key);
    }

    /** 두 회원이 공개 일정을 하나씩 만들고, 서로의 일정과 자기 일정에 리뷰와 좋아요를 남깁니다. */
    @BeforeEach
    void twoAccounts() throws Exception {
        leaver = register();
        friend = register();
        leaverRoute = publicRoute(leaver);
        friendRoute = publicRoute(friend);
        for (Account account : List.of(leaver, friend)) {
            for (long route : new long[] { leaverRoute, friendRoute }) {
                ok(post("/api/review"), account.access(), Map.of("routeId", route, "dayIndex", 1, "content", "합성 리뷰"));
                ok(post("/api/v1/users/" + account.id() + "/routes/" + hashids.encode(route) + "/likes"), account.access(), null);
            }
        }
        jdbc.update("INSERT INTO ai_generation_job (id, user_id, request_hash, request_json, status, created_at, version)"
                + " VALUES (?, ?, 'h', '{}', 'DONE', CURRENT_TIMESTAMP, 0)", UUID.randomUUID().toString(), leaver.id());
    }

    // ---- 탈퇴 ----

    @Test
    void 비밀번호가_맞아야_탈퇴한다() throws Exception {
        for (Map<String, String> body : List.of(Map.of("password", "wrong-pass"), Map.of("password", ""), Map.<String, String>of())) {
            assertThat(send(post("/api/user/delete"), leaver.access(), body).getStatus()).isEqualTo(400);
        }
        assertThat(send(post("/api/user/delete"), leaver.access(), null).getStatus()).isEqualTo(400);
        assertThat(send(get("/api/user/me"), leaver.access(), null).getStatus()).isEqualTo(200);

        leave(leaver);

        assertThat(send(get("/api/user/me"), leaver.access(), null).getStatus()).isEqualTo(401);
    }

    @Test
    void 틀린_비밀번호는_이유를_구분할_수_있게_알린다() throws Exception {
        MockHttpServletResponse response = send(post("/api/user/delete"), leaver.access(), Map.of("password", "wrong-pass"));

        assertThat(body(response).path("code").asText()).isEqualTo("WRONG_PASSWORD");
    }

    // ---- 복구할 수 있는 3일 동안 ----

    @Test
    void 탈퇴한_회원의_공개_일정과_리뷰는_다른_사람에게_보이지_않는다() throws Exception {
        assertThat(send(get("/api/route/" + hashids.encode(leaverRoute)), null, null).getStatus()).isEqualTo(200);

        leave(leaver);

        assertThat(send(get("/api/route/" + hashids.encode(leaverRoute)), null, null).getStatus()).isEqualTo(401);
        assertThat(send(get("/api/route/" + hashids.encode(leaverRoute)), friend.access(), null).getStatus()).isEqualTo(403);
        assertThat(ok(get("/api/v1/users/" + friend.id() + "/likes"), friend.access(), null)).hasSize(1);
        assertThat(ok(get("/api/review/" + hashids.encode(friendRoute) + "/1"), friend.access(), null)).hasSize(1);
    }

    @Test
    void 탈퇴한_계정으로_로그인하면_비밀번호가_맞을_때만_복구할_날짜를_알린다() throws Exception {
        leave(leaver);

        JsonNode right = body(send(post("/api/v1/auth/authenticate"), null, credentials(leaver, PASSWORD)));
        assertThat(right.path("code").asText()).isEqualTo("ACCOUNT_WITHDRAWN");
        LocalDate until = LocalDate.now(SEOUL).plusDays(3);
        assertThat(right.path("message").asText())
                .contains(until.getMonthValue() + "월 " + until.getDayOfMonth() + "일");

        MockHttpServletResponse wrong = send(post("/api/v1/auth/authenticate"), null, credentials(leaver, "wrong-pass"));
        assertThat(wrong.getStatus()).isEqualTo(400);
        assertThat(body(wrong).path("code").asText()).isNotEqualTo("ACCOUNT_WITHDRAWN");
        assertThat(wrong.getContentAsString()).doesNotContain("access_token");
    }

    @Test
    void 복구하면_바로_로그인되고_일정과_리뷰가_돌아온다() throws Exception {
        leave(leaver);

        JsonNode restored = ok(post("/api/v1/auth/restore"), null, credentials(leaver, PASSWORD));

        String access = restored.path("access_token").asText();
        assertThat(restored.path("user_id").asInt()).isEqualTo(leaver.id());
        assertThat(ok(get("/api/user/routes"), access, null)).hasSize(1);
        assertThat(send(get("/api/route/" + hashids.encode(leaverRoute)), null, null).getStatus()).isEqualTo(200);
        assertThat(ok(get("/api/review/" + hashids.encode(friendRoute) + "/1"), friend.access(), null)).hasSize(2);
        assertThat(send(post("/api/v1/auth/authenticate"), null, credentials(leaver, PASSWORD)).getStatus()).isEqualTo(200);
        withdrawnDaysAgo(leaver, 10); // 탈퇴 표시가 없으면 날짜가 남아 있어도 지우지 않는다
        cleanup.removeWithdrawn();
        assertThat(count("travel_user", "memberid", leaver.id())).isOne();
    }

    @Test
    void 비밀번호가_틀리면_복구하지_않고_여러_번_틀리면_잠시_막는다() throws Exception {
        leave(leaver);

        for (int i = 0; i < 10; i++) {
            assertThat(send(post("/api/v1/auth/restore"), null, credentials(leaver, "wrong-pass")).getStatus()).isEqualTo(400);
        }
        assertThat(send(post("/api/v1/auth/restore"), null, credentials(leaver, PASSWORD)).getStatus()).isEqualTo(429);
        assertThat(jdbc.queryForObject("SELECT delflag FROM travel_user WHERE memberid = ?", String.class, leaver.id())).isEqualTo("Y");
    }

    @Test
    void 셋째_날까지는_지우지_않고_복구할_수_있다() throws Exception {
        leave(leaver);
        withdrawnDaysAgo(leaver, 3);

        cleanup.removeWithdrawn();

        assertThat(send(post("/api/v1/auth/restore"), null, credentials(leaver, PASSWORD)).getStatus()).isEqualTo(200);
    }

    // ---- 3일이 지난 뒤 ----

    @Test
    void 기간이_지나면_정리하기_전이라도_복구할_수_없다() throws Exception {
        leave(leaver);
        withdrawnDaysAgo(leaver, 4);

        assertThat(send(post("/api/v1/auth/restore"), null, credentials(leaver, PASSWORD)).getStatus()).isEqualTo(400);
        assertThat(body(send(post("/api/v1/auth/authenticate"), null, credentials(leaver, PASSWORD))).path("code").asText())
                .isNotEqualTo("ACCOUNT_WITHDRAWN");
    }

    @Test
    void 기간이_지나면_그_회원의_데이터만_모두_지우고_같은_이메일로_다시_가입할_수_있다() throws Exception {
        leave(leaver);
        withdrawnDaysAgo(leaver, 4);

        cleanup.removeWithdrawn();

        assertThat(count("travel_user", "memberid", leaver.id())).isZero();
        assertThat(count("token", "memberid", leaver.id())).isZero();
        assertThat(count("ai_generation_job", "user_id", leaver.id())).isZero();
        assertThat(count("route", "memberid", leaver.id())).isZero();
        assertThat(count("review", "memberid", leaver.id())).isZero();
        assertThat(count("review", "route_id", leaverRoute)).as("그 회원의 일정에 남긴 리뷰").isZero();
        assertThat(count("member_like_route", "memberid", leaver.id())).isZero();
        assertThat(count("member_like_route", "rt_id", leaverRoute)).isZero();

        assertThat(count("route", "id", friendRoute)).isOne();
        assertThat(count("review", "memberid", friend.id())).isOne();
        assertThat(count("member_like_route", "memberid", friend.id())).isOne();
        assertThat(send(get("/api/user/me"), friend.access(), null).getStatus()).isEqualTo(200);
        assertThat(send(post("/api/v1/auth/register"), null, signup(leaver.email())).getStatus()).isEqualTo(200);
    }

    // ---- 도우미 ----

    private Account register() throws Exception {
        String email = UUID.randomUUID() + "@example.invalid";
        JsonNode login = ok(post("/api/v1/auth/register"), null, signup(email));
        return new Account(email, login.path("user_id").asInt(), login.path("access_token").asText());
    }

    private static Map<String, Object> signup(String email) {
        return Map.of("email", email, "password", PASSWORD, "nickname", "tester", "over14", true, "termsAgreed", true);
    }

    private static Map<String, Object> credentials(Account account, String password) {
        return Map.of("email", account.email(), "password", password);
    }

    private long publicRoute(Account account) throws Exception {
        ok(post("/api/route"), account.access(), Map.of("title", "합성", "startDate", "2026-12-01",
                "endDate", "2026-12-01", "places", List.of(List.of())));
        jdbc.update("UPDATE route SET is_public = 1 WHERE memberid = ?", account.id());
        return jdbc.queryForObject("SELECT id FROM route WHERE memberid = ?", Long.class, account.id());
    }

    private void leave(Account account) throws Exception {
        assertThat(send(post("/api/user/delete"), account.access(), Map.of("password", PASSWORD)).getStatus()).isEqualTo(200);
    }

    private void withdrawnDaysAgo(Account account, int days) {
        jdbc.update("UPDATE travel_user SET deletedate = ? WHERE memberid = ?", LocalDate.now(SEOUL).minusDays(days), account.id());
    }

    private int count(String table, String column, Object value) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE " + column + " = ?", Integer.class, value);
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, String token, Object body) throws Exception {
        MockHttpServletResponse response = send(request, token, body);
        assertThat(response.getStatus()).isEqualTo(200);
        return body(response);
    }

    private JsonNode body(MockHttpServletResponse response) throws Exception {
        return json.readTree(response.getContentAsByteArray());
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, String token, Object body) throws Exception {
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        if (body != null) {
            request.contentType("application/json").content(json.writeValueAsBytes(body));
        }
        return mvc.perform(request).andReturn().getResponse();
    }
}
