package com.example.project.global;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;

import com.example.project.global.exception.CustomException;
import com.example.project.global.exception.ExternalApiUnavailableException;
import com.example.project.global.exception.RouteEditConflictException;
import com.example.project.global.exception.RouteSaveKeyReusedException;
import com.example.project.security.auth.LoginRateLimitedException;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.extern.slf4j.Slf4j;

import java.util.Set;

import org.springframework.dao.ConcurrencyFailureException;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.InvalidDataAccessApiUsageException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.AuthenticationServiceException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.transaction.TransactionException;

@Slf4j
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final String BAD_REQUEST_MESSAGE = "요청을 처리할 수 없습니다. 요청 내용을 확인해 주세요.";

    /** 서비스 코드가 안내 문구를 담아 직접 던지는 표준 예외. 라이브러리도 던지므로 던진 곳까지 확인합니다. */
    private static final Set<Class<?>> STANDARD_TYPES =
            Set.of(RuntimeException.class, IllegalArgumentException.class, IllegalStateException.class);
    private static final String APP_PACKAGE = "com.example.project.";

    // -------------------------------
    // 1) 커스텀 예외 처리
    // -------------------------------
    @ExceptionHandler(CustomException.class)
    public ResponseEntity<ErrorResponse> handleCustomException(CustomException e) {

        ErrorResponse response = ErrorResponse.builder()
                .success(false)
                .message(e.getMessage())
                .code(e.getCode())
                .build();

        return ResponseEntity.badRequest().body(response);
    }

    // -------------------------------
    // 1-1) 외부 API 일시 장애 → 503 (클라이언트는 잠시 후 재시도)
    // -------------------------------
    @ExceptionHandler(ExternalApiUnavailableException.class)
    public ResponseEntity<ErrorResponse> handleExternalApiUnavailable(ExternalApiUnavailableException e) {

        ErrorResponse response = ErrorResponse.builder()
                .success(false)
                .message(e.getMessage())
                .code("EXTERNAL_API_UNAVAILABLE")
                .build();

        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .header(HttpHeaders.RETRY_AFTER, "30")
                .body(response);
    }

    /** 비밀번호를 너무 자주 틀림 → 429 */
    @ExceptionHandler(LoginRateLimitedException.class)
    public ResponseEntity<ErrorResponse> handleLoginRateLimited(LoginRateLimitedException e) {

        ErrorResponse response = ErrorResponse.builder()
                .success(false)
                .message(e.getMessage())
                .code("LOGIN_RATE_LIMITED")
                .build();

        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .header(HttpHeaders.RETRY_AFTER, String.valueOf(e.getRetryAfterSeconds()))
                .body(response);
    }

    // -------------------------------
    // 1-2) @Valid 요청 본문 검증 실패 → 400
    //      (처리기가 없으면 아래 Exception 처리기로 떨어져 500이 됩니다)
    // -------------------------------
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleValidation(MethodArgumentNotValidException e) {

        String message = e.getBindingResult().getFieldErrors().stream()
                .map(fe -> fe.getField() + ": " + fe.getDefaultMessage())
                .findFirst()
                .orElse("요청 값을 확인해 주세요.");

        ErrorResponse response = ErrorResponse.builder()
                .success(false)
                .message(message)
                .code("INVALID_REQUEST")
                .build();

        return ResponseEntity.badRequest().body(response);
    }

    // -------------------------------
    // 2) RuntimeException 처리
    // -------------------------------
    @ExceptionHandler(RuntimeException.class)
    public ResponseEntity<ErrorResponse> handleRuntime(RuntimeException e) {

        ErrorResponse response = ErrorResponse.builder()
                .success(false)
                .message(publicMessage(e))
                .code("RUNTIME_EXCEPTION")
                .build();

        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(response);
    }

    // -------------------------------
    // 3) IllegalStateException 처리
    // -------------------------------
    @ExceptionHandler(IllegalStateException.class)
    public ResponseEntity<ErrorResponse> handleIllegalState(IllegalStateException e) {

        ErrorResponse response = ErrorResponse.builder()
                .success(false)
                .message(publicMessage(e))
                .code("ILLEGAL_STATE")
                .build();

        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(response);
    }

    // -------------------------------
    // 3-1) DB 제약 위반·동시 수정 충돌 → 409
    // -------------------------------
    @ExceptionHandler({ DataIntegrityViolationException.class, ConcurrencyFailureException.class })
    public ResponseEntity<ErrorResponse> handleDataConflict(DataAccessException e) {
        logRejected(e);

        ErrorResponse response = ErrorResponse.builder()
                .success(false)
                .message("저장할 수 없는 값이거나 이미 저장된 데이터와 충돌합니다. 확인 후 다시 시도해 주세요.")
                .code("DATA_CONFLICT")
                .build();

        return ResponseEntity.status(HttpStatus.CONFLICT).body(response);
    }

    /** 다른 창이나 기기에서 먼저 고친 일정을 덮어쓰려 함 → 409. 저장된 내용은 그대로 둡니다. */
    @ExceptionHandler(RouteEditConflictException.class)
    public ResponseEntity<ErrorResponse> handleRouteEditConflict(RouteEditConflictException e) {

        ErrorResponse response = ErrorResponse.builder()
                .success(false)
                .message(e.getMessage())
                .code("ROUTE_EDIT_CONFLICT")
                .build();

        return ResponseEntity.status(HttpStatus.CONFLICT).body(response);
    }

    /** 이미 저장에 쓴 Idempotency-Key로 다른 내용을 보냄 → 409. 기존 일정의 ID는 알려 주지 않습니다. */
    @ExceptionHandler(RouteSaveKeyReusedException.class)
    public ResponseEntity<ErrorResponse> handleSaveKeyReused(RouteSaveKeyReusedException e) {

        ErrorResponse response = ErrorResponse.builder()
                .success(false)
                .message(e.getMessage())
                .code("SAVE_KEY_REUSED")
                .build();

        return ResponseEntity.status(HttpStatus.CONFLICT).body(response);
    }

    // -------------------------------
    // 3-2) DB 장애 → 500 (로그인 중 장애는 AuthenticationServiceException으로 감싸져 옵니다)
    // -------------------------------
    @ExceptionHandler({ DataAccessException.class, TransactionException.class, AuthenticationServiceException.class })
    public ResponseEntity<ErrorResponse> handleInfrastructure(RuntimeException e) {
        return handleException(e);
    }

    /** 식별자가 null인 요청처럼 DB에 가기 전에 거절된 호출은 DB 장애가 아니므로 기존 400을 유지합니다. */
    @ExceptionHandler(InvalidDataAccessApiUsageException.class)
    public ResponseEntity<ErrorResponse> handleInvalidDataAccess(InvalidDataAccessApiUsageException e) {
        return handleRuntime(e);
    }

    // -------------------------------
    // 4) 예상 못한 모든 예외 처리
    //    잘못된 경로 변수·메서드·주소처럼 스프링이 4xx로 정한 예외는 그 상태를 씁니다.
    // -------------------------------
    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleException(Exception e) {

        if (e instanceof org.springframework.web.ErrorResponse web && web.getStatusCode().is4xxClientError()) {
            return ResponseEntity.status(web.getStatusCode())
                    .headers(web.getHeaders())
                    .body(ErrorResponse.builder()
                            .success(false)
                            .message(BAD_REQUEST_MESSAGE)
                            .code("INVALID_REQUEST")
                            .build());
        }
        log.error("처리하지 못한 예외", e);

        ErrorResponse response = ErrorResponse.builder()
                .success(false)
                .message("서버 내부 오류가 발생했습니다.")
                .code("INTERNAL_SERVER_ERROR")
                .build();

        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(response);
    }

    /** 사용자에게 보여도 되는 문구면 그대로, 라이브러리가 만든 문구면 일반 안내로 바꿉니다. */
    private static String publicMessage(RuntimeException e) {
        boolean forUser = e instanceof AccessDeniedException
                || e instanceof AuthenticationException
                || e.getClass().getName().startsWith(APP_PACKAGE)
                || STANDARD_TYPES.contains(e.getClass()) && thrownByApp(e);
        if (forUser) {
            return e.getMessage();
        }
        logRejected(e);
        return BAD_REQUEST_MESSAGE;
    }

    /** 요청 때문에 난 오류는 종류와 위치만 남깁니다. 예외 문구에는 이메일 같은 입력값이 섞일 수 있습니다. */
    private static void logRejected(RuntimeException e) {
        StackTraceElement[] trace = e.getStackTrace();
        log.warn("내부 예외를 일반 안내로 응답: {} at {}", e.getClass().getName(), trace.length > 0 ? trace[0] : "?");
    }

    private static boolean thrownByApp(RuntimeException e) {
        StackTraceElement[] trace = e.getStackTrace();
        return trace.length > 0 && trace[0].getClassName().startsWith(APP_PACKAGE);
    }

    // -------------------------------
    // 에러 응답 공통 구조
    // -------------------------------
    @Data
    @Builder
    @AllArgsConstructor
    public static class ErrorResponse {
        private boolean success;
        private String message;
        private String code;
    }
}
