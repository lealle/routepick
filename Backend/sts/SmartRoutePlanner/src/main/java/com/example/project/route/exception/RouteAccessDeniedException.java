package com.example.project.route.exception;

import org.springframework.http.HttpStatus;

/**
 * 일정에 접근할 권한이 없을 때 서비스가 던지고, 각 컨트롤러가 잡아 401/403 으로 바꿉니다.
 * <p>
 * 전역 {@code GlobalExceptionHandler} 는 RuntimeException 을 400 으로 바꾸므로,
 * 이 예외는 컨트롤러에서 직접 처리합니다(PR #15 와 같은 방식).
 */
public class RouteAccessDeniedException extends RuntimeException {

    public enum Reason {
        /** 비공개 일정을 비로그인 사용자가 요청함 → 401 */
        LOGIN_REQUIRED,
        /** 로그인했지만 작성자가 아님 → 403 */
        NOT_OWNER
    }

    private final Reason reason;

    public RouteAccessDeniedException(Reason reason) {
        super(reason == Reason.LOGIN_REQUIRED ? "로그인이 필요한 일정입니다." : "본인 일정만 볼 수 있습니다.");
        this.reason = reason;
    }

    public Reason getReason() {
        return reason;
    }

    public HttpStatus getStatus() {
        return reason == Reason.LOGIN_REQUIRED ? HttpStatus.UNAUTHORIZED : HttpStatus.FORBIDDEN;
    }
}
