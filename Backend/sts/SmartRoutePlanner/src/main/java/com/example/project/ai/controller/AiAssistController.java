package com.example.project.ai.controller;

import java.util.regex.Pattern;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.example.project.ai.client.AiServerClient;
import com.example.project.ai.dto.AiGenerationRequest;
import com.example.project.ai.exception.AiServerException;
import com.example.project.ai.ratelimit.AiRateLimiter;
import com.example.project.ai.ratelimit.AiRateLimiter.Kind;
import com.example.project.member.domain.TravelUser;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;

import lombok.RequiredArgsConstructor;

/**
 * 프론트가 AI 서버(/py/optimize, /py/nearby)를 직접 부르던 것을 Spring을 거치게 합니다(R4). 체류 시간 추천(/stay)도 같은 경로입니다.
 * 로그인한 사용자만, 사용자별 횟수 제한 안에서, 내부 키를 붙여 AI 서버로 넘깁니다.
 * 응답은 그대로 돌려주되, /stay는 minutes만 확인해 돌려줍니다.
 */
@RestController
@RequiredArgsConstructor
@RequestMapping("/api/ai")
public class AiAssistController {

    /** 한 번에 넘길 수 있는 장소 수(일차 목록 안의 장소 합계). AI 비용과 처리 시간 상한. */
    static final int MAX_PLACES = 100;

    /** /optimize 일수 상한. /generate(AiGenerationRequest)와 같은 값입니다. */
    static final int MAX_DAYS = AiGenerationRequest.MAX_DAYS;

    static final int MAX_STAY_NAME = 100;
    static final int MAX_STAY_TYPES = 8;
    static final int MIN_STAY_MINUTES = 5;
    static final int MAX_STAY_MINUTES = 480;
    private static final Pattern STAY_TYPE = Pattern.compile("[a-z0-9_]{1,50}");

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

    /** 장소 1건의 체류 시간 추천. 추천할 수 없으면 minutes가 null입니다. */
    @PostMapping("/stay")
    public ResponseEntity<JsonNode> stay(@AuthenticationPrincipal TravelUser user, @RequestBody JsonNode body) {
        ObjectNode request = stayRequest(body);
        rateLimiter.consume(user.getId(), Kind.ASSIST);
        return ResponseEntity.ok(stayResponse(client.post("/stay", request)));
    }

    /** 검사를 통과한 name과 types만 새로 담습니다. 그 밖의 필드는 AI 서버로 보내지 않습니다. */
    private static ObjectNode stayRequest(JsonNode body) {
        JsonNode nameNode = body.path("name");
        String name = nameNode.isTextual() ? nameNode.textValue().strip() : "";
        if (name.isEmpty() || name.codePointCount(0, name.length()) > MAX_STAY_NAME) {
            throw new IllegalArgumentException("장소 이름은 1~" + MAX_STAY_NAME + "자여야 합니다.");
        }
        JsonNode types = body.path("types");
        if (!types.isArray() || types.size() > MAX_STAY_TYPES) {
            throw new IllegalArgumentException("장소 유형을 확인해 주세요.");
        }
        ObjectNode request = JsonNodeFactory.instance.objectNode().put("name", name);
        ArrayNode allowedTypes = request.putArray("types");
        for (JsonNode type : types) {
            if (!type.isTextual() || !STAY_TYPE.matcher(type.textValue()).matches()) {
                throw new IllegalArgumentException("장소 유형을 확인해 주세요.");
            }
            allowedTypes.add(type.textValue());
        }
        return request;
    }

    private static ObjectNode stayResponse(JsonNode response) {
        JsonNode minutes = response.path("minutes");
        boolean valid = minutes.isNull() || (minutes.isIntegralNumber() && minutes.canConvertToInt()
                && minutes.intValue() >= MIN_STAY_MINUTES && minutes.intValue() <= MAX_STAY_MINUTES);
        if (!valid) {
            throw new AiServerException("AI_BAD_RESPONSE", "AI 서버 응답을 읽을 수 없습니다.", null);
        }
        return JsonNodeFactory.instance.objectNode().set("minutes", minutes);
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
