package com.example.project.ai.controller;

import java.util.Map;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import com.example.project.ai.exception.AiGenerationBusyException;
import com.example.project.ai.exception.AiJobNotFoundException;
import com.example.project.ai.exception.AiRateLimitedException;
import com.example.project.ai.exception.AiServerException;

/**
 * AI 생성 API 전용 오류 응답. 전역 처리기(GlobalExceptionHandler)는 RuntimeException을 모두 400으로 바꾸므로,
 * AI 컨트롤러에 한해 먼저 처리합니다(가장 높은 순서).
 */
@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(assignableTypes = { AiGenerationController.class, AiAssistController.class })
public class AiGenerationExceptionHandler {

    static final String RETRY_AFTER_SECONDS = "10";

    @ExceptionHandler(AiGenerationBusyException.class)
    public ResponseEntity<Map<String, Object>> busy(AiGenerationBusyException e) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .header(HttpHeaders.RETRY_AFTER, RETRY_AFTER_SECONDS)
                .body(body("AI_GENERATION_BUSY", e.getMessage()));
    }

    @ExceptionHandler(AiRateLimitedException.class)
    public ResponseEntity<Map<String, Object>> rateLimited(AiRateLimitedException e) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .header(HttpHeaders.RETRY_AFTER, String.valueOf(e.getRetryAfterSeconds()))
                .body(body("AI_RATE_LIMITED", e.getMessage()));
    }

    /** 동기 호출(재최적화·주변 맛집)에서 AI 서버가 실패한 경우. 상세 내용 없이 코드만. */
    @ExceptionHandler(AiServerException.class)
    public ResponseEntity<Map<String, Object>> aiServer(AiServerException e) {
        HttpStatus status = "AI_SERVER_TIMEOUT".equals(e.getCode()) ? HttpStatus.GATEWAY_TIMEOUT : HttpStatus.BAD_GATEWAY;
        return ResponseEntity.status(status).body(body(e.getCode(), e.getMessage()));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, Object>> badArgument(IllegalArgumentException e) {
        return ResponseEntity.badRequest().body(body("INVALID_REQUEST", e.getMessage()));
    }

    @ExceptionHandler(AiJobNotFoundException.class)
    public ResponseEntity<Map<String, Object>> notFound(AiJobNotFoundException e) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(body("AI_JOB_NOT_FOUND", e.getMessage()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, Object>> invalid(MethodArgumentNotValidException e) {
        return ResponseEntity.badRequest().body(body("INVALID_REQUEST", "일정 생성 조건을 확인해 주세요."));
    }

    private static Map<String, Object> body(String code, String message) {
        return Map.of("success", false, "code", code, "message", message);
    }
}
