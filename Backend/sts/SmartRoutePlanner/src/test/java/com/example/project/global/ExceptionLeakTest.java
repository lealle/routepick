package com.example.project.global;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import java.util.Map;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.InvalidDataAccessApiUsageException;
import org.springframework.dao.InvalidDataAccessResourceUsageException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.InternalAuthenticationServiceException;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.HttpClientErrorException;

import com.example.project.global.exception.PlaceApiException;
import com.example.project.global.exception.RouteNotFoundException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** 예외 종류별 상태 코드와, 내부 예외의 원문이 응답에 나가지 않는지 확인합니다. */
class ExceptionLeakTest {

    private static final String SECRET = "UK_INTERNAL_DETAIL";

    @RestController
    static class ThrowingController {
        private final RuntimeException failure;

        ThrowingController(RuntimeException failure) {
            this.failure = failure;
        }

        @GetMapping("/fail")
        String fail() {
            throw failure;
        }
    }

    static Stream<Arguments> 내부_예외() {
        return Stream.of(
                Arguments.of(409, "DATA_CONFLICT", new DataIntegrityViolationException(SECRET)),
                Arguments.of(409, "DATA_CONFLICT", new OptimisticLockingFailureException(SECRET)),
                Arguments.of(500, "INTERNAL_SERVER_ERROR", new InvalidDataAccessResourceUsageException(SECRET)),
                Arguments.of(500, "INTERNAL_SERVER_ERROR", new CannotCreateTransactionException(SECRET)),
                // 로그인 중 DB 장애. 스프링이 DB 오류 문구를 그대로 담아 인증 예외로 감쌉니다.
                Arguments.of(500, "INTERNAL_SERVER_ERROR", new InternalAuthenticationServiceException(SECRET)),
                // 상태는 기존 400을 유지하고 문구만 감춥니다.
                Arguments.of(400, "RUNTIME_EXCEPTION", new InvalidDataAccessApiUsageException(SECRET)),
                Arguments.of(400, "RUNTIME_EXCEPTION", new NullPointerException(SECRET)),
                Arguments.of(400, "RUNTIME_EXCEPTION", new HttpClientErrorException(HttpStatus.FORBIDDEN, SECRET)),
                Arguments.of(400, "RUNTIME_EXCEPTION", thrownByLibrary(() -> Map.of(SECRET, 1, SECRET, 2))),
                Arguments.of(400, "ILLEGAL_STATE", thrownByLibrary(ExceptionLeakTest::reuseStream)));
    }

    static Stream<Arguments> 사용자에게_보이는_예외() {
        return Stream.of(
                Arguments.of("RUNTIME_EXCEPTION", new IllegalArgumentException("Route not found id=7")),
                Arguments.of("RUNTIME_EXCEPTION", new RuntimeException("유저 정보를 찾을 수 없습니다.")),
                Arguments.of("RUNTIME_EXCEPTION", new AccessDeniedException("본인이 만든 일정만 수정·삭제할 수 있습니다.")),
                Arguments.of("RUNTIME_EXCEPTION", new BadCredentialsException("자격 증명에 실패하였습니다.")),
                Arguments.of("RUNTIME_EXCEPTION", new PlaceApiException("Google Place Details 좌표 정보 없음")),
                Arguments.of("ILLEGAL_STATE", new IllegalStateException("이미 가입된 이메일입니다.")),
                Arguments.of("ROUTE_NOT_FOUND", new RouteNotFoundException()));
    }

    @ParameterizedTest(name = "{2}")
    @MethodSource("내부_예외")
    void 내부_예외는_일반_문구로_바꾼다(int status, String code, RuntimeException failure) throws Exception {
        MockHttpServletResponse response = respond(failure);

        assertThat(response.getStatus()).isEqualTo(status);
        JsonNode body = new ObjectMapper().readTree(response.getContentAsByteArray());
        assertThat(body.path("success").asBoolean(true)).isFalse();
        assertThat(body.path("code").asText()).isEqualTo(code);
        assertThat(body.path("message").asText()).isNotBlank()
                .doesNotContain(SECRET).isNotEqualTo(failure.getMessage());
    }

    @ParameterizedTest(name = "{1}")
    @MethodSource("사용자에게_보이는_예외")
    void 서비스가_만든_안내_문구와_400은_그대로다(String code, RuntimeException failure) throws Exception {
        MockHttpServletResponse response = respond(failure);

        assertThat(response.getStatus()).isEqualTo(400);
        JsonNode body = new ObjectMapper().readTree(response.getContentAsByteArray());
        assertThat(body.path("code").asText()).isEqualTo(code);
        assertThat(body.path("message").asText()).isEqualTo(failure.getMessage());
    }

    @Test
    void 테스트용_라이브러리_예외는_실제로_라이브러리가_던진_것이다() {
        assertThat(thrownByLibrary(() -> Map.of(SECRET, 1, SECRET, 2))).hasMessageContaining(SECRET);
    }

    private static MockHttpServletResponse respond(RuntimeException failure) throws Exception {
        return MockMvcBuilders.standaloneSetup(new ThrowingController(failure))
                .setControllerAdvice(new GlobalExceptionHandler()).build()
                .perform(get("/fail")).andReturn().getResponse();
    }

    private static void reuseStream() {
        Stream<String> stream = Stream.of("a");
        stream.toList();
        stream.toList();
    }

    private static RuntimeException thrownByLibrary(Runnable action) {
        try {
            action.run();
        } catch (RuntimeException e) {
            return e;
        }
        throw new AssertionError("예외가 나지 않았습니다.");
    }
}
