package com.example.project.security.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.security.SecureRandom;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.TravelUserRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** 가입 입력 검사와 이메일 대소문자 처리를 실제 필터·JPA와 메모리 H2로 확인합니다. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:signup;MODE=Oracle;DB_CLOSE_DELAY=-1",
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
class SignupValidationTest {

    private static final String PASSWORD = "synthetic-pass";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired TravelUserRepository users;
    @Autowired PasswordEncoder encoder;

    @DynamicPropertySource
    static void signingKey(DynamicPropertyRegistry registry) {
        byte[] bytes = new byte[48];
        new SecureRandom().nextBytes(bytes);
        String key = Base64.getEncoder().encodeToString(bytes);
        registry.add("application.security.jwt.secret-key", () -> key);
    }

    static Stream<Arguments> rejected() {
        return Stream.of(
                Arguments.of("모두 빈 문자열", Map.of("email", "", "password", "", "nickname", ""), "이메일"),
                Arguments.of("빈 이메일", Map.of("email", ""), "이메일을 입력"),
                Arguments.of("이메일 항목 없음", without("email"), "이메일을 입력"),
                Arguments.of("이메일 형식 아님", Map.of("email", "not-an-email"), "이메일 형식"),
                Arguments.of("이메일 101자", Map.of("email", "u".repeat(60) + "@" + "d".repeat(32) + ".invalid"), "이메일은 100자"),
                Arguments.of("비밀번호 항목 없음", without("password"), "비밀번호를 입력"),
                Arguments.of("비밀번호 7자", Map.of("password", "1234567"), "비밀번호는 8자"),
                Arguments.of("한글 30자(90바이트) 비밀번호", Map.of("password", "가".repeat(30)), "비밀번호가 너무 깁니다"),
                Arguments.of("영문 73자 비밀번호", Map.of("password", "a".repeat(73)), "비밀번호가 너무 깁니다"),
                Arguments.of("닉네임 항목 없음", without("nickname"), "닉네임을 입력"),
                Arguments.of("공백 닉네임", Map.of("nickname", "  "), "닉네임을 입력"),
                Arguments.of("닉네임 51자", Map.of("nickname", "가".repeat(51)), "닉네임은 50자"),
                Arguments.of("성별 FEMALE", Map.of("gender", "FEMALE"), "성별"),
                Arguments.of("나이 확인 없음", without("over14"), "만 14세 이상"),
                Arguments.of("만 14세 미만", Map.of("over14", false), "만 14세 이상"),
                Arguments.of("약관 동의 없음", without("termsAgreed"), "이용약관에 동의"),
                Arguments.of("약관 동의 안 함", Map.of("termsAgreed", false), "이용약관에 동의"));
    }

    /** 값이 null인 항목은 요청에서 뺍니다. */
    private static Map<String, Object> without(String field) {
        Map<String, Object> change = new HashMap<>();
        change.put(field, null);
        return change;
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("rejected")
    void 잘못된_가입_입력은_저장하지_않고_400과_항목_안내를_준다(String name, Map<String, Object> change, String expected)
            throws Exception {
        long before = users.count();

        MockHttpServletResponse response = register(change);

        assertThat(response.getStatus()).isEqualTo(400);
        JsonNode body = json.readTree(response.getContentAsByteArray());
        assertThat(body.path("success").asBoolean(true)).isFalse();
        assertThat(body.path("message").asText()).contains(expected)
                .doesNotContain("email:", "password:", "nickname:", "gender:");
        assertThat(users.count()).isEqualTo(before);
    }

    @Test
    void 여러_항목이_잘못되면_모두_알려_준다() throws Exception {
        JsonNode body = json.readTree(register(Map.of("email", "", "password", "", "nickname", ""))
                .getContentAsByteArray());
        assertThat(body.path("message").asText()).contains("이메일", "비밀번호", "닉네임");
    }

    @Test
    void 경계값과_성별_없는_가입은_받는다() throws Exception {
        assertThat(register(Map.of("password", "12345678")).getStatus()).isEqualTo(200);
        assertThat(register(Map.of("password", "가".repeat(24))).getStatus()).isEqualTo(200);
        assertThat(register(Map.of("nickname", "가".repeat(50))).getStatus()).isEqualTo(200);
        assertThat(register(Map.of("email", "u".repeat(60) + "@" + "d".repeat(31) + ".invalid")).getStatus())
                .isEqualTo(200);
        assertThat(register(without("gender")).getStatus()).isEqualTo(200);
    }

    @Test
    void 대소문자만_다른_이메일은_같은_계정이고_어느_쪽으로도_로그인한다() throws Exception {
        String email = UUID.randomUUID() + "-User@Example.invalid";
        assertThat(register(Map.of("email", email)).getStatus()).isEqualTo(200);
        long after = users.count();

        MockHttpServletResponse again = register(Map.of("email", email.toLowerCase()));

        assertThat(again.getStatus()).isEqualTo(400);
        assertThat(json.readTree(again.getContentAsByteArray()).path("message").asText())
                .isEqualTo("이미 가입된 이메일입니다.");
        assertThat(users.count()).isEqualTo(after);
        assertThat(login(email, PASSWORD)).isEqualTo(200);
        assertThat(login(email.toLowerCase(), PASSWORD)).isEqualTo(200);
        assertThat(login(email.toUpperCase(), PASSWORD)).isEqualTo(200);
        assertThat(login(email.toUpperCase(), "wrong-password")).isEqualTo(400);
    }

    @Test
    void 대문자로_저장된_기존_계정은_그대로_로그인하고_다시_가입되지_않는다() throws Exception {
        String stored = UUID.randomUUID() + "-Old@Example.invalid";
        save(stored, PASSWORD);

        assertThat(login(stored, PASSWORD)).isEqualTo(200);
        assertThat(login(stored.toLowerCase(), PASSWORD)).isEqualTo(200);
        assertThat(register(Map.of("email", stored.toLowerCase())).getStatus()).isEqualTo(400);
        assertThat(users.findByEmail(stored)).as("저장된 이메일은 바꾸지 않는다").isPresent();
    }

    @Test
    void 이미_대소문자만_다른_두_계정은_각자_저장된_이메일로_로그인한다() throws Exception {
        String lower = UUID.randomUUID() + "-twin@example.invalid";
        String upper = lower.replace("twin", "Twin");
        save(lower, "password-lower");
        save(upper, "password-upper");

        assertThat(login(lower, "password-lower")).isEqualTo(200);
        assertThat(login(upper, "password-upper")).isEqualTo(200);
        assertThat(login(lower, "password-upper")).isEqualTo(400);
        // 어느 계정인지 정할 수 없으면 고르지 않고 거절한다.
        assertThat(login(lower.toUpperCase(), "password-lower")).isEqualTo(400);
    }

    private void save(String email, String password) {
        users.save(TravelUser.builder().email(email).nickname("old").password(encoder.encode(password)).build());
    }

    private int login(String email, String password) throws Exception {
        return send("authenticate", Map.of("email", email, "password", password)).getStatus();
    }

    /** 이메일 열은 100자라 더 긴 계정은 없습니다. 넘는 값은 로그인 횟수를 세는 메모리에도 남기지 않습니다. */
    @Test
    void 로그인과_복구는_100자가_넘는_이메일을_확인하지_않고_거절한다() throws Exception {
        String email = "u".repeat(60) + "@" + "d".repeat(32) + ".invalid";
        for (String endpoint : new String[] { "authenticate", "restore" }) {
            for (int i = 0; i <= LoginAttemptLimiter.ATTEMPTS; i++) {
                MockHttpServletResponse response = send(endpoint, Map.of("email", email, "password", PASSWORD));

                assertThat(response.getStatus()).isEqualTo(400);
                assertThat(json.readTree(response.getContentAsByteArray()).path("message").asText()).contains("이메일은 100자");
            }
        }
    }

    /** 올바른 가입 요청에서 일부 항목만 바꿔 보냅니다. */
    private MockHttpServletResponse register(Map<String, Object> change) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("email", UUID.randomUUID() + "@example.invalid",
                "password", PASSWORD, "nickname", "tester", "gender", "F", "over14", true, "termsAgreed", true));
        body.putAll(change);
        body.values().removeIf(java.util.Objects::isNull);
        return send("register", body);
    }

    private MockHttpServletResponse send(String endpoint, Map<String, Object> body) throws Exception {
        return mvc.perform(post("/api/v1/auth/" + endpoint)
                .contentType("application/json").content(json.writeValueAsBytes(body)))
                .andReturn().getResponse();
    }
}
