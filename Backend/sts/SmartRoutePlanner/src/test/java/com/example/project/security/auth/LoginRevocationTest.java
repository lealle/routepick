package com.example.project.security.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.Date;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;

import com.example.project.member.repository.TravelUserRepository;
import com.example.project.member.service.TravelUserService;
import com.example.project.security.user.ChangePasswordRequest;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.SignatureAlgorithm;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;

/** 로그아웃·비밀번호 변경·탈퇴 뒤에 이전 토큰을 쓸 수 없는지 실제 필터·JPA와 메모리 H2로 확인합니다. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:revocation;MODE=Oracle;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=10000",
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
class LoginRevocationTest {

    private static final String PASSWORD = "synthetic-pass";
    private static final String NEW_PASSWORD = "synthetic-new-pass";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate tx;
    @Autowired TravelUserRepository users;
    @Autowired TravelUserService userService;
    @Value("${application.security.jwt.secret-key}") String secretKey;

    private String email;

    private record Login(String access, String refresh) { }

    @DynamicPropertySource
    static void signingKey(DynamicPropertyRegistry registry) {
        byte[] bytes = new byte[48];
        new SecureRandom().nextBytes(bytes);
        String key = Base64.getEncoder().encodeToString(bytes);
        registry.add("application.security.jwt.secret-key", () -> key);
    }

    @BeforeEach
    void newAccount() throws Exception {
        email = UUID.randomUUID() + "@example.invalid";
        assertThat(send(post("/api/v1/auth/register"), null, Map.of("email", email, "password", PASSWORD,
                "nickname", "tester", "over14", true, "termsAgreed", true)).getStatus()).isEqualTo(200);
    }

    // ---- 로그아웃: 그 로그인만 끝난다 ----

    @Test
    void 로그아웃하면_접근_토큰과_갱신_토큰을_모두_쓸_수_없다() throws Exception {
        Login login = login(PASSWORD);

        assertThat(logout(login.access())).isEqualTo(200);

        assertRefused(login);
    }

    @Test
    void 갱신한_뒤_로그아웃하거나_갱신_전_접근_토큰으로_로그아웃해도_그_로그인이_끝난다() throws Exception {
        for (boolean useNewest : new boolean[] { true, false }) {
            Login first = login(PASSWORD);
            Login renewed = renew(first);

            assertThat(logout(useNewest ? renewed.access() : first.access())).isEqualTo(200);

            assertRefused(first);
            assertRefused(renewed);
        }
    }

    @Test
    void 접근_토큰이_만료된_뒤_로그아웃해도_갱신할_수_없다() throws Exception {
        Login login = login(PASSWORD);

        assertThat(logout(expired(login.access()))).isEqualTo(200);

        assertRefused(login);
    }

    @Test
    void 한_기기의_로그아웃은_다른_기기의_로그인을_끝내지_않는다() throws Exception {
        Login first = login(PASSWORD);
        Login second = login(PASSWORD);

        assertThat(logout(first.access())).isEqualTo(200);

        assertThat(refresh(first.refresh()).getStatus()).isIn(400, 401);
        assertThat(me(second.access())).isEqualTo(200);
        assertThat(refresh(second.refresh()).getStatus()).isEqualTo(200);
    }

    @Test
    void 토큰이_없거나_잘못된_로그아웃은_오류를_내지_않는다() throws Exception {
        Login login = login(PASSWORD);
        assertThat(send(post("/api/v1/auth/logout"), null, null).getStatus()).isEqualTo(200);
        assertThat(logout("not.a.jwt")).isEqualTo(200);
        assertThat(me(login.access())).isEqualTo(200);
    }

    // ---- 비밀번호 변경·탈퇴: 모든 로그인이 끝난다 ----

    @Test
    void 비밀번호를_바꾸면_모든_로그인이_끝나고_새_비밀번호로만_로그인한다() throws Exception {
        Login other = login(PASSWORD);
        Login current = login(PASSWORD);

        assertThat(send(post("/api/user/change-password"), current.access(), passwordChange()).getStatus())
                .isEqualTo(200);

        assertRefused(current);
        assertRefused(other);
        assertThat(authenticate(PASSWORD).getStatus()).isEqualTo(400);
        assertThat(me(login(NEW_PASSWORD).access())).isEqualTo(200);
    }

    @Test
    void 비밀번호_변경이_거절되면_로그인은_그대로다() throws Exception {
        Login login = login(PASSWORD);

        assertThat(send(post("/api/user/change-password"), login.access(), Map.of("currentPassword", "wrong",
                "newPassword", NEW_PASSWORD, "confirmationPassword", NEW_PASSWORD)).getStatus()).isEqualTo(400);

        assertThat(me(login.access())).isEqualTo(200);
        assertThat(refresh(login.refresh()).getStatus()).isEqualTo(200);
    }

    @Test
    void 새_비밀번호는_가입과_같은_규칙을_지켜야_하고_거절되면_로그인은_그대로다() throws Exception {
        Login login = login(PASSWORD);

        for (String refused : new String[] { "", "1234567", "가".repeat(25) }) {
            MockHttpServletResponse response = send(post("/api/user/change-password"), login.access(),
                    Map.of("currentPassword", PASSWORD, "newPassword", refused, "confirmationPassword", refused));
            assertThat(response.getStatus()).as(refused).isEqualTo(400);
            assertThat(json.readTree(response.getContentAsByteArray()).path("code").asText()).isEqualTo("INVALID_REQUEST");
        }
        assertThat(send(post("/api/user/change-password"), login.access(), Map.of()).getStatus()).isEqualTo(400);

        assertThat(me(login.access())).isEqualTo(200);
        assertThat(authenticate(PASSWORD).getStatus()).isEqualTo(200);
    }

    @Test
    void 탈퇴하면_모든_로그인이_끝나고_일정_생성과_복구도_할_수_없다() throws Exception {
        Login other = login(PASSWORD);
        Login current = login(PASSWORD);

        assertThat(send(post("/api/user/delete"), current.access(), Map.of("password", PASSWORD)).getStatus()).isEqualTo(200);

        assertRefused(current);
        assertRefused(other);
        assertThat(send(post("/api/route"), current.access(), Map.of("title", "합성", "startDate", "2026-12-01",
                "endDate", "2026-12-01", "places", java.util.List.of(java.util.List.of()))).getStatus()).isEqualTo(401);
        assertThat(send(post("/api/user/restore"), current.access(), null).getStatus()).isEqualTo(401);
        assertThat(authenticate(PASSWORD).getStatus()).isEqualTo(400);
        assertThat(users.findByEmail(email).orElseThrow().getDelflag()).isEqualTo("Y");
    }

    @Test
    void 토큰이_취소되지_않았어도_탈퇴한_회원은_갱신할_수_없다() throws Exception {
        Login login = login(PASSWORD);
        jdbc.update("UPDATE travel_user SET delflag = 'Y' WHERE email = ?", email);

        assertThat(refresh(login.refresh()).getStatus()).isIn(400, 401);
    }

    // ---- 갱신 ----

    @Test
    void 정상_갱신은_새_접근_토큰을_주고_갱신_토큰은_그대로_다시_쓸_수_있다() throws Exception {
        Login login = login(PASSWORD);

        Login renewed = renew(login);

        assertThat(renewed.access()).isNotEqualTo(login.access());
        assertThat(renewed.refresh()).isEqualTo(login.refresh());
        assertThat(me(renewed.access())).isEqualTo(200);
        assertThat(me(login.access())).as("이전 접근 토큰").isEqualTo(401);
        assertThat(me(renew(renewed).access())).isEqualTo(200);
    }

    @Test
    void 두_번째_기기에서_로그인해도_첫_기기는_갱신해_이어_쓴다() throws Exception {
        Login first = login(PASSWORD);
        Login second = login(PASSWORD);
        assertThat(me(first.access())).isEqualTo(401);

        Login renewed = renew(first);

        assertThat(me(renewed.access())).isEqualTo(200);
        assertThat(me(second.access())).isEqualTo(401);
        assertThat(me(renew(second).access())).isEqualTo(200);
    }

    @Test
    void 접근_토큰으로_갱신하거나_갱신_토큰으로_API를_부를_수_없다() throws Exception {
        Login login = login(PASSWORD);

        assertThat(refresh(login.access()).getStatus()).isIn(400, 401);
        assertThat(me(login.refresh())).isEqualTo(401);
        assertThat(me(login.access())).as("거절된 갱신은 로그인을 바꾸지 않는다").isEqualTo(200);
    }

    @Test
    void 이번_변경_전에_발급한_갱신_토큰은_거절되고_다시_로그인하면_된다() throws Exception {
        MockHttpServletResponse response = refresh(sign(Jwts.claims().setSubject(email)
                .setId(UUID.randomUUID().toString()).setExpiration(new Date(System.currentTimeMillis() + 60_000))));

        assertThat(response.getStatus()).isIn(400, 401);
        assertThat(json.readTree(response.getContentAsByteArray()).path("message").asText()).contains("다시 로그인");
        assertThat(me(login(PASSWORD).access())).isEqualTo(200);
    }

    @Test
    void 헤더가_없거나_만료된_갱신은_거절된다() throws Exception {
        assertThat(send(post("/api/v1/auth/refresh-token"), null, null).getStatus()).isIn(400, 401);
        assertThat(refresh(expired(login(PASSWORD).refresh())).getStatus()).isIn(400, 401);
    }

    // ---- 동시에 일어날 때와 저장에 실패할 때 ----

    @Test
    void 탈퇴가_저장되는_동안_온_갱신은_새_토큰을_받지_못한다() throws Exception {
        Login login = login(PASSWORD);
        CompletableFuture<Void> leaving = commitSlowly(() -> userService.deleteUser(() -> email, PASSWORD));

        MockHttpServletResponse response = refresh(login.refresh());

        leaving.get(10, TimeUnit.SECONDS);
        assertThat(response.getStatus()).isIn(400, 401);
    }

    @Test
    void 탈퇴가_저장되는_동안_온_로그인은_새_토큰을_받지_못한다() throws Exception {
        CompletableFuture<Void> leaving = commitSlowly(() -> userService.deleteUser(() -> email, PASSWORD));

        MockHttpServletResponse response = authenticate(PASSWORD);

        leaving.get(10, TimeUnit.SECONDS);
        assertThat(response.getStatus()).isIn(400, 401);
    }

    @Test
    void 비밀번호_변경이_저장되는_동안_이전_비밀번호로_온_로그인은_새_토큰을_받지_못한다() throws Exception {
        CompletableFuture<Void> changing = commitSlowly(() -> userService.changePassword(ChangePasswordRequest.builder()
                .currentPassword(PASSWORD).newPassword(NEW_PASSWORD).confirmationPassword(NEW_PASSWORD).build(),
                () -> email));

        MockHttpServletResponse response = authenticate(PASSWORD);

        changing.get(10, TimeUnit.SECONDS);
        assertThat(response.getStatus()).isIn(400, 401);
    }

    @Test
    void 새_토큰을_저장하지_못하면_기존_로그인이_남는다() throws Exception {
        Login login = login(PASSWORD);
        jdbc.execute("ALTER TABLE token ADD CONSTRAINT no_new_token CHECK (id <= "
                + jdbc.queryForObject("SELECT MAX(id) FROM token", Integer.class) + ")");
        try {
            assertThat(authenticate(PASSWORD).getStatus()).isEqualTo(409);
            assertThat(refresh(login.refresh()).getStatus()).isEqualTo(409);
        } finally {
            jdbc.execute("ALTER TABLE token DROP CONSTRAINT no_new_token");
        }
        assertThat(me(login.access())).isEqualTo(200);
        assertThat(refresh(login.refresh()).getStatus()).isEqualTo(200);
    }

    /** 다른 요청이 바꿨지만 아직 커밋하지 않은 상태를 만들고, 잠시 뒤 커밋합니다. */
    private CompletableFuture<Void> commitSlowly(Runnable change) throws Exception {
        CountDownLatch changed = new CountDownLatch(1);
        CompletableFuture<Void> done = CompletableFuture.runAsync(() -> tx.executeWithoutResult(status -> {
            change.run();
            users.flush();
            changed.countDown();
            try {
                Thread.sleep(700);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }));
        assertThat(changed.await(10, TimeUnit.SECONDS)).isTrue();
        return done;
    }

    private void assertRefused(Login login) throws Exception {
        assertThat(me(login.access())).as("접근 토큰").isEqualTo(401);
        MockHttpServletResponse response = refresh(login.refresh());
        assertThat(response.getStatus()).as("갱신 토큰").isIn(400, 401);
        assertThat(response.getContentAsString()).doesNotContain("access_token");
    }

    private static Map<String, Object> passwordChange() {
        return Map.of("currentPassword", PASSWORD, "newPassword", NEW_PASSWORD, "confirmationPassword", NEW_PASSWORD);
    }

    private Login login(String password) throws Exception {
        return tokens(authenticate(password));
    }

    private Login renew(Login login) throws Exception {
        return tokens(refresh(login.refresh()));
    }

    private Login tokens(MockHttpServletResponse response) throws Exception {
        assertThat(response.getStatus()).isEqualTo(200);
        JsonNode body = json.readTree(response.getContentAsByteArray());
        return new Login(body.get("access_token").asText(), body.get("refresh_token").asText());
    }

    private MockHttpServletResponse authenticate(String password) throws Exception {
        return send(post("/api/v1/auth/authenticate"), null, Map.of("email", email, "password", password));
    }

    private MockHttpServletResponse refresh(String token) throws Exception {
        return send(post("/api/v1/auth/refresh-token"), token, null);
    }

    private int logout(String token) throws Exception {
        return send(post("/api/v1/auth/logout"), token, null).getStatus();
    }

    private int me(String token) throws Exception {
        return send(get("/api/user/me"), token, null).getStatus();
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, String token, Object body)
            throws Exception {
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        if (body != null) {
            request.contentType("application/json").content(json.writeValueAsBytes(body));
        }
        return mvc.perform(request).andReturn().getResponse();
    }

    /** 같은 내용에 만료 시각만 지난 토큰. 실제 시간이 지난 상태를 대신합니다. */
    private String expired(String token) {
        Claims claims = Jwts.parserBuilder().setSigningKey(Decoders.BASE64.decode(secretKey)).build()
                .parseClaimsJws(token).getBody();
        return sign(claims.setExpiration(new Date(System.currentTimeMillis() - 60_000)));
    }

    private String sign(Claims claims) {
        return Jwts.builder().setClaims(claims)
                .signWith(Keys.hmacShaKeyFor(Decoders.BASE64.decode(secretKey)), SignatureAlgorithm.HS256).compact();
    }
}
