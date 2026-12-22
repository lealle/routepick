package com.example.project.global;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;

import com.example.project.global.exception.CustomException;
import com.example.project.global.exception.ExternalApiUnavailableException;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;

@RestControllerAdvice
public class GlobalExceptionHandler {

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
                .message(e.getMessage())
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
                .message(e.getMessage())
                .code("ILLEGAL_STATE")
                .build();

        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(response);
    }

    // -------------------------------
    // 4) 예상 못한 모든 예외 처리
    // -------------------------------
    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleException(Exception e) {

        ErrorResponse response = ErrorResponse.builder()
                .success(false)
                .message("서버 내부 오류가 발생했습니다.")
                .code("INTERNAL_SERVER_ERROR")
                .build();

        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(response);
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
