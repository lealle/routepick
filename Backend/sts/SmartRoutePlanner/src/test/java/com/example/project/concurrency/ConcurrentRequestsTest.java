package com.example.project.concurrency;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.hashids.Hashids;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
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

import com.example.project.ai.client.AiServerClient;
import com.example.project.place.service.GooglePlacesClient;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** 여러 요청이 겹칠 때만 드러나는 문제를 HTTP 경계에서 확인합니다. DB 연결은 2개뿐이고 Google과 AI 서버는 가짜입니다. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:concurrent;MODE=Oracle;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=10000",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa", "spring.datasource.password=",
        "spring.datasource.hikari.maximum-pool-size=2", "spring.datasource.hikari.connection-timeout=1000",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "application.security.jwt.expiration=3600000",
        "application.security.jwt.refresh-token.expiration=86400000",
        "hashids.salt=test-only", "hashids.min-length=8",
        "google.maps.apiKey=offline", "google.places.api-key=offline",
        "app.ai-generation.internal-api-key=offline",
        "app.ai-generation.base-url=http://127.0.0.1:1"
})
@AutoConfigureMockMvc(print = MockMvcPrint.NONE, printOnlyOnFailure = false)
class ConcurrentRequestsTest {

    private static final String PASSWORD = "synthetic-pass";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired Hashids hashids;
    @MockBean GooglePlacesClient google;
    @MockBean AiServerClient ai;

    private final ExecutorService threads = Executors.newFixedThreadPool(8);

    private record Account(String email, int id, String access) { }

    @DynamicPropertySource
    static void signingKey(DynamicPropertyRegistry registry) {
        byte[] bytes = new byte[48];
        new SecureRandom().nextBytes(bytes);
        String key = Base64.getEncoder().encodeToString(bytes);
        registry.add("application.security.jwt.secret-key", () -> key);
    }

    @AfterEach
    void stopThreads() {
        threads.shutdownNow();
    }

    @Test
    void 장소_확인이_느려도_다른_회원은_기다리지_않는다() throws Exception {
        List<Account> savers = List.of(register(), register());
        Account reader = register();
        CountDownLatch waiting = new CountDownLatch(2);
        CountDownLatch answer = new CountDownLatch(1);
        when(google.fetchPlaceId(anyString())).thenAnswer(call -> {
            waiting.countDown();
            answer.await(20, TimeUnit.SECONDS);
            return call.getArgument(0);
        });

        List<Future<MockHttpServletResponse>> saves = new ArrayList<>();
        for (Account saver : savers) {
            saves.add(threads.submit(() -> send(post("/api/route"), saver.access(), route("slow-" + saver.id()))));
        }
        assertThat(waiting.await(10, TimeUnit.SECONDS)).isTrue();
        Future<MockHttpServletResponse> read = threads.submit(() -> send(get("/api/user/me"), reader.access(), null));
        try {
            assertThat(read.get(10, TimeUnit.SECONDS).getStatus()).isEqualTo(200);
        } finally {
            answer.countDown();
        }

        for (Future<MockHttpServletResponse> save : saves) {
            assertThat(save.get(10, TimeUnit.SECONDS).getStatus()).isEqualTo(200);
        }
    }

    @Test
    void 같은_좋아요가_동시에_와도_하나만_남는다() throws Exception {
        Account owner = register();
        Account fan = register();
        when(google.fetchPlaceId(anyString())).thenAnswer(call -> call.getArgument(0));
        String id = hashids.encode(ok(post("/api/route"), owner.access(), route("liked")).asLong());
        ok(patch("/api/route/" + id + "/visibility"), owner.access(), Map.of("isPublic", true));

        List<Integer> statuses = together(6, () ->
                send(post("/api/v1/users/" + fan.id() + "/routes/" + id + "/likes"), fan.access(), null).getStatus());

        assertThat(statuses).containsOnlyOnce(200).doesNotContain(500);
        assertThat(ok(get("/api/user/likes"), fan.access(), null)).hasSize(1);
    }

    @Test
    void 같은_AI_요청이_동시에_와도_한_번만_센다() throws Exception {
        Account user = register();
        CountDownLatch finish = new CountDownLatch(1);
        when(ai.generate(org.mockito.ArgumentMatchers.any())).thenAnswer(call -> {
            finish.await(20, TimeUnit.SECONDS);
            return json.readTree("{\"optimized_places\":[]}");
        });
        try {
            List<JsonNode> jobs = together(6, () -> {
                MockHttpServletResponse response = send(post("/api/ai/generations"), user.access(), trip("서울"));
                assertThat(response.getStatus()).isEqualTo(202);
                return body(response);
            });

            assertThat(jobs).extracting(job -> job.path("jobId").asText()).containsOnly(jobs.get(0).path("jobId").asText());
            // 1분에 3번까지라 다른 조건으로 두 번 더 만들 수 있어야 한다
            assertThat(send(post("/api/ai/generations"), user.access(), trip("부산")).getStatus()).isEqualTo(202);
            assertThat(send(post("/api/ai/generations"), user.access(), trip("대구")).getStatus()).isEqualTo(202);
            assertThat(send(post("/api/ai/generations"), user.access(), trip("광주")).getStatus()).isEqualTo(429);
        } finally {
            finish.countDown();
        }
    }

    @Test
    void 프로필_저장과_겹쳐도_탈퇴가_취소되지_않는다() throws Exception {
        for (int i = 0; i < 10; i++) {
            Account user = register();
            CyclicBarrier start = new CyclicBarrier(2);
            Future<Integer> leave = threads.submit(() -> {
                start.await();
                return send(post("/api/user/delete"), user.access(), Map.of("password", PASSWORD)).getStatus();
            });
            // 비밀번호를 확인하는 동안 저장이 끼어들도록 여러 번 보낸다. 탈퇴한 뒤의 요청은 401이다.
            Future<?> edit = threads.submit(() -> {
                start.await();
                while (send(put("/api/user/profile"), user.access(), Map.of("nickname", "새 이름")).getStatus() == 200) {
                    // 탈퇴할 때까지 계속 저장한다
                }
                return null;
            });

            assertThat(leave.get(20, TimeUnit.SECONDS)).isEqualTo(200);
            edit.get(20, TimeUnit.SECONDS);
            assertThat(jdbc.queryForObject("SELECT delflag FROM travel_user WHERE memberid = ?", String.class, user.id()))
                    .as("%d번째", i).isEqualTo("Y");
        }
    }

    private <T> List<T> together(int count, Callable<T> action) throws Exception {
        CyclicBarrier start = new CyclicBarrier(count);
        List<Future<T>> running = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            running.add(threads.submit(() -> {
                start.await(10, TimeUnit.SECONDS);
                return action.call();
            }));
        }
        List<T> results = new ArrayList<>();
        for (Future<T> one : running) {
            results.add(one.get(20, TimeUnit.SECONDS));
        }
        return results;
    }

    private static Map<String, Object> route(String placeId) {
        return Map.of("title", "합성 일정", "startDate", "2027-01-01", "endDate", "2027-01-01",
                "places", List.of(List.of(Map.of("placeId", placeId, "placeName", "합성 장소"))));
    }

    private static Map<String, Object> trip(String city) {
        return Map.of("destination", List.of(city), "days", 2, "tags", List.of());
    }

    private Account register() throws Exception {
        String email = UUID.randomUUID() + "@example.invalid";
        JsonNode created = ok(post("/api/v1/auth/register"), null,
                Map.of("email", email, "password", PASSWORD, "nickname", "합성", "over14", true, "termsAgreed", true));
        return new Account(email, created.path("user_id").asInt(), created.path("access_token").asText());
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, String access, Object body) throws Exception {
        MockHttpServletResponse response = send(request, access, body);
        assertThat(response.getStatus()).isEqualTo(200);
        return body(response);
    }

    private JsonNode body(MockHttpServletResponse response) throws Exception {
        return json.readTree(response.getContentAsByteArray());
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, String access, Object body) throws Exception {
        if (access != null) {
            request.header("Authorization", "Bearer " + access);
        }
        if (body != null) {
            request.contentType("application/json").content(json.writeValueAsBytes(body));
        }
        return mvc.perform(request).andReturn().getResponse();
    }
}
