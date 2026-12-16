package com.example.project.ai.controller;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.example.project.ai.client.AiServerClient;
import com.example.project.ai.dto.AiGenerationRequest;
import com.example.project.ai.ratelimit.AiRateLimiter;
import com.example.project.ai.ratelimit.AiRateLimiter.Kind;
import com.example.project.member.domain.TravelUser;
import com.fasterxml.jackson.databind.JsonNode;

import lombok.RequiredArgsConstructor;

/**
 * 프론트가 AI 서버(/py/optimize, /py/nearby)를 직접 부르던 것을 Spring을 거치게 합니다(R4).
 * 로그인한 사용자만, 사용자별 횟수 제한 안에서, 내부 키를 붙여 AI 서버로 넘깁니다. 응답은 그대로 돌려줍니다.
 */
@RestController
@RequiredArgsConstructor
@RequestMapping("/api/ai")
public class AiAssistController {

    /** 한 번에 넘길 수 있는 장소 수(일차 목록 안의 장소 합계). AI 비용과 처리 시간 상한. */
    static final int MAX_PLACES = 100;

    /** /optimize 일수 상한. /generate(AiGenerationRequest)와 같은 값입니다. */
    static final int MAX_DAYS = AiGenerationRequest.MAX_DAYS;

    private final AiServerClient client;
    private final AiRateLimiter rateLimiter;

    @PostMapping("/optimize")
    public ResponseEntity<JsonNode> optimize(@AuthenticationPrincipal TravelUser user, @RequestBody JsonNode body) {
        if (body != null && body.has("days") && !isValidDays(body.get("days"))) {
            throw new IllegalArgumentException("일수는 1~" + MAX_DAYS + " 사이의 정수여야 합니다.");
        }
        return forward(user, "/optimize", body);
    }

    @PostMapping("/nearby")
    public ResponseEntity<JsonNode> nearby(@AuthenticationPrincipal TravelUser user, @RequestBody JsonNode body) {
        return forward(user, "/nearby", body);
    }

    private ResponseEntity<JsonNode> forward(TravelUser user, String path, JsonNode body) {
        if (body == null || !body.isObject() || countPlaces(body.get("places")) > MAX_PLACES) {
            throw new IllegalArgumentException("장소 목록을 확인해 주세요.");
        }
        rateLimiter.consume(user.getId(), Kind.ASSIST);
        return ResponseEntity.ok(client.post(path, body));
    }

    /** days가 있으면 1~MAX_DAYS 정수여야 합니다. 없으면 AI 서버 기본값(1)을 씁니다. /nearby는 days를 쓰지 않습니다. */
    static boolean isValidDays(JsonNode days) {
        if (days == null || !days.isIntegralNumber() || !days.canConvertToInt()) {
            return false;
        }
        int value = days.intValue();
        return value >= 1 && value <= MAX_DAYS;
    }

    /** /optimize는 장소 목록, /nearby는 일차별 장소 목록의 목록을 받습니다. 둘 다 장소 수를 셉니다. */
    static int countPlaces(JsonNode places) {
        if (places == null || !places.isArray()) {
            return 0;
        }
        int count = 0;
        for (JsonNode item : places) {
            count += item.isArray() ? item.size() : 1;
        }
        return count;
    }
}
