package com.example.project.security.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import com.example.project.ai.domain.AiGenerationJob;
import com.example.project.ai.repository.AiGenerationJobRepository;
import com.example.project.global.cleanup.ExpiredDataCleanup;
import com.example.project.place.domain.Place;
import com.example.project.place.repository.PlaceRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** 인터넷에 공개했을 때의 기본값: 로그인 시도 제한, 닫힌 시험용 주소와 API 문서, 끝난 기록 정리. 실제 필터와 메모리 H2를 씁니다. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:publicaccess;MODE=Oracle;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa", "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        // 테스트 전용 값(256비트 base64). 운영 키 아님.
        "application.security.jwt.secret-key=dGVzdC1vbmx5LXNlY3JldC1rZXktZm9yLWp3dC0zMi1ieXRlcyEhIQ==",
        "application.security.jwt.expiration=3600000",
        "application.security.jwt.refresh-token.expiration=86400000",
        "hashids.salt=test-only", "hashids.min-length=8",
        "google.maps.apiKey=offline", "google.places.api-key=offline",
        "app.ai-generation.internal-api-key=offline",
        "app.ai-generation.base-url=http://127.0.0.1:1"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE, printOnlyOnFailure = false)
class PublicAccessTest {

    private static final String PASSWORD = "synthetic-pass";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate db;
    @Autowired ExpiredDataCleanup cleanup;
    @Autowired AiGenerationJobRepository jobs;
    @Autowired PlaceRepository places;

    // ---- 로그인 시도 제한 ----

    @Test
    void 비밀번호를_열_번_틀리면_맞는_비밀번호도_잠시_막고_기다릴_시간을_알려_준다() throws Exception {
        String email = newAccount();
        for (int i = 0; i < 10; i++) {
            assertThat(login(email, "wrong-pass").getStatus()).isEqualTo(400);
        }

        MockHttpServletResponse blocked = login(email, PASSWORD);

        assertThat(blocked.getStatus()).isEqualTo(429);
        assertThat(Integer.parseInt(blocked.getHeader("Retry-After"))).isBetween(1, 61);
        JsonNode body = json.readTree(blocked.getContentAsString());
        assertThat(body.path("code").asText()).isEqualTo("LOGIN_RATE_LIMITED");
        assertThat(body.path("message").asText()).contains("잠시 후");
    }

    @Test
    void 대소문자나_공백만_바꿔도_같은_계정으로_센다() throws Exception {
        String email = newAccount();
        for (int i = 0; i < 10; i++) {
            login(i % 2 == 0 ? email.toUpperCase() : " " + email, "wrong-pass");
        }
        assertThat(login(email, PASSWORD).getStatus()).isEqualTo(429);
    }

    @Test
    void 로그인에_성공하면_틀린_횟수를_다시_세고_다른_계정은_막지_않는다() throws Exception {
        String email = newAccount();
        String other = newAccount();
        for (int round = 0; round < 2; round++) {
            for (int i = 0; i < 9; i++) {
                login(email, "wrong-pass");
            }
            assertThat(login(email, PASSWORD).getStatus()).isEqualTo(200);
        }
        for (int i = 0; i < 11; i++) {
            login(email, "wrong-pass");
        }
        assertThat(login(email, PASSWORD).getStatus()).isEqualTo(429);
        assertThat(login(other, PASSWORD).getStatus()).isEqualTo(200);
    }

    @Test
    void 없는_계정도_똑같이_막아_가입_여부를_알_수_없다() throws Exception {
        String unknown = UUID.randomUUID() + "@example.invalid";
        for (int i = 0; i < 10; i++) {
            assertThat(login(unknown, "wrong-pass").getStatus()).isEqualTo(400);
        }
        assertThat(login(unknown, "wrong-pass").getStatus()).isEqualTo(429);
    }

    // ---- 시험용 주소와 API 문서 ----

    @Test
    void 시험용_주소는_없고_API_문서는_로그인_없이_열리지_않는다() throws Exception {
        assertThat(status("/api/v1/auth/demo-controller")).isEqualTo(404);
        for (String path : List.of("/api/test", "/v3/api-docs", "/v3/api-docs/swagger-config", "/swagger-ui/index.html")) {
            assertThat(status(path)).as(path).isEqualTo(401);
        }
    }

    @Nested
    @TestPropertySource(properties = {
            "app.api-docs-public=true",
            "spring.datasource.url=jdbc:h2:mem:publicdocs;MODE=Oracle;DB_CLOSE_DELAY=-1"
    })
    class 개발_환경에서_문서를_연_경우 {
        @Test
        void API_문서가_열린다(@Autowired MockMvc open) throws Exception {
            for (String path : List.of("/v3/api-docs", "/swagger-ui/index.html")) {
                assertThat(open.perform(get(path)).andReturn().getResponse().getStatus()).as(path).isEqualTo(200);
            }
        }
    }

    // ---- 끝난 기록 정리 ----

    @Test
    void 끝난_로그인만_지우고_쓰는_로그인은_그대로_이어진다() throws Exception {
        String email = newAccount();
        JsonNode old = tokens(login(email, PASSWORD));
        JsonNode current = tokens(login(email, PASSWORD));
        assertThat(send(post("/api/v1/auth/logout"), old.path("access_token").asText(), null).getStatus()).isEqualTo(200);
        int before = tokenRows(email);

        cleanup.run();

        assertThat(tokenRows(email)).isLessThan(before);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM token WHERE revoked = TRUE AND expired = TRUE", Integer.class)).isZero();
        assertThat(send(get("/api/user/me"), current.path("access_token").asText(), null).getStatus()).isEqualTo(200);
        assertThat(send(post("/api/v1/auth/refresh-token"), current.path("refresh_token").asText(), null).getStatus()).isEqualTo(200);
        assertThat(send(post("/api/v1/auth/refresh-token"), old.path("refresh_token").asText(), null).getStatus()).isEqualTo(400);
    }

    @Test
    void 기한이_지난_로그인은_취소하지_않았어도_지우고_기한을_모르는_예전_행은_남긴다() throws Exception {
        String email = newAccount();
        assertThat(db.queryForObject("SELECT COUNT(*) FROM token t JOIN travel_user u ON u.memberid = t.memberid"
                + " WHERE u.email = ? AND t.expires_at IS NULL", Integer.class, email)).as("새 행은 기한을 남긴다").isZero();
        db.update("UPDATE token SET expires_at = ? WHERE token LIKE 'login:%' AND memberid = (SELECT memberid FROM travel_user WHERE email = ?)",
                java.sql.Timestamp.from(Instant.now().minus(1, ChronoUnit.DAYS)), email);
        db.update("UPDATE token SET expires_at = NULL WHERE token NOT LIKE 'login:%' AND memberid = (SELECT memberid FROM travel_user WHERE email = ?)", email);

        cleanup.run();

        assertThat(tokenRows(email)).isEqualTo(1);
    }

    @Test
    void 끝난_지_일주일이_지난_AI_작업만_지운다() {
        Instant now = Instant.now();
        AiGenerationJob old = AiGenerationJob.create(1, "a", "{}", now.minus(8, ChronoUnit.DAYS));
        old.markFailed("X", "x", now.minus(8, ChronoUnit.DAYS));
        AiGenerationJob recent = AiGenerationJob.create(1, "b", "{}", now.minus(1, ChronoUnit.DAYS));
        recent.markDone("{}", now.minus(1, ChronoUnit.DAYS));
        AiGenerationJob abandoned = AiGenerationJob.create(1, "c", "{}", now.minus(8, ChronoUnit.DAYS));
        AiGenerationJob running = AiGenerationJob.create(1, "d", "{}", now);
        jobs.saveAll(List.of(old, recent, abandoned, running));

        cleanup.run();

        assertThat(jobs.findAll()).extracting(AiGenerationJob::getId)
                .contains(recent.getId(), running.getId()).doesNotContain(old.getId(), abandoned.getId());
    }

    // ---- 저장된 장소 검색 ----

    @Test
    void 저장된_장소를_이름_주소_종류로_찾고_없으면_빈_목록이다() {
        Place palace = new Place();
        palace.setGooglePlaceId("search-1");
        palace.setName("경복궁");
        palace.setFormattedAddress("서울 종로구");
        palace.setTypes(List.of("tourist_attraction"));
        Place plain = new Place();
        plain.setGooglePlaceId("search-2");
        plain.setName("해운대");
        plain.setFormattedAddress("부산 해운대구");
        places.saveAll(List.of(palace, plain));

        assertThat(places.searchByKeyword("복궁")).extracting(Place::getName).containsExactly("경복궁");
        assertThat(places.searchByKeyword("종로")).extracting(Place::getName).containsExactly("경복궁");
        assertThat(places.searchByKeyword("tourist")).extracting(Place::getName).containsExactly("경복궁");
        assertThat(places.searchByKeyword("해운대")).extracting(Place::getName).containsExactly("해운대");
        assertThat(places.searchByKeyword("제주")).isEmpty();
    }

    private int tokenRows(String email) {
        return db.queryForObject("SELECT COUNT(*) FROM token WHERE memberid = (SELECT memberid FROM travel_user WHERE email = ?)",
                Integer.class, email);
    }

    private String newAccount() throws Exception {
        String email = UUID.randomUUID() + "@example.invalid";
        assertThat(send(post("/api/v1/auth/register"), null,
                Map.of("email", email, "password", PASSWORD, "nickname", "tester")).getStatus()).isEqualTo(200);
        return email;
    }

    private MockHttpServletResponse login(String email, String password) throws Exception {
        return send(post("/api/v1/auth/authenticate"), null, Map.of("email", email, "password", password));
    }

    private JsonNode tokens(MockHttpServletResponse response) throws Exception {
        assertThat(response.getStatus()).isEqualTo(200);
        return json.readTree(response.getContentAsString());
    }

    private int status(String path) throws Exception {
        return send(get(path), null, null).getStatus();
    }

    private MockHttpServletResponse send(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request,
            String token, Object body) throws Exception {
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        if (body != null) {
            request.contentType("application/json").content(json.writeValueAsBytes(body));
        }
        MockHttpServletResponse response = mvc.perform(request).andReturn().getResponse();
        response.setCharacterEncoding("UTF-8");
        return response;
    }
}
