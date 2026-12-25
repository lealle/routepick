package com.example.project.transit;

import java.util.Map;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.example.project.member.domain.TravelUser;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;

/** 두 곳 사이의 전철 시간. 로그인한 회원만 씁니다. 좌표가 주소 기록에 남지 않게 조회도 POST로 받습니다. */
@RestController
@RequiredArgsConstructor
@RequestMapping("/api/transit")
class TransitController {

    private final TransitService service;

    /** 화면이 조회 단추를 보일지 정할 때 씁니다. 밖으로 요청을 보내지 않습니다. */
    @GetMapping
    public Map<String, Boolean> status() {
        return Map.of("enabled", service.enabled());
    }

    @PostMapping("/leg")
    public TransitLegResponse leg(@AuthenticationPrincipal TravelUser user, @Valid @RequestBody TransitLegRequest request) {
        return service.find(user.getId(), request);
    }

    /** 전역 처리기는 RuntimeException을 모두 400으로 바꾸므로 여기서 먼저 처리합니다. */
    @ExceptionHandler(TransitRateLimitedException.class)
    ResponseEntity<Map<String, Object>> rateLimited(TransitRateLimitedException e) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .header(HttpHeaders.RETRY_AFTER, String.valueOf(e.getRetryAfterSeconds()))
                .body(Map.of("success", false, "code", "TRANSIT_RATE_LIMITED", "message", e.getMessage()));
    }
}
