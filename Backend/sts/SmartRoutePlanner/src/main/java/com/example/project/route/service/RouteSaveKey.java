package com.example.project.route.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

import com.example.project.global.exception.CustomException;
import com.example.project.route.domain.CustomPlace;
import com.example.project.route.domain.Travel;
import com.example.project.route.dto.RouteCreateRequestDto;

/**
 * 일정 저장 시도 하나를 나타내는 값. 클라이언트가 보낸 {@code Idempotency-Key}로 만듭니다.
 *
 * @param key  사용자 번호와 키의 해시. 사용자마다 달라 다른 계정의 일정에 닿지 않습니다.
 *             DB가 유니크 위반 로그에 열 값을 찍기 때문에 받은 키를 그대로 저장하지 않습니다.
 * @param hash 저장되는 내용(제목, 날짜, 일자별 장소와 순서, 날짜별 값)의 해시
 */
public record RouteSaveKey(String key, String hash) {

    // UUID.fromString은 "1-1-1-1-1"도 받으므로 모양을 직접 확인합니다.
    private static final Pattern UUID_FORMAT =
            Pattern.compile("[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}");

    static RouteSaveKey of(String idempotencyKey, Integer userId, RouteCreateRequestDto dto) {
        if (!UUID_FORMAT.matcher(idempotencyKey).matches()) {
            throw new CustomException("Idempotency-Key는 UUID 형식이어야 합니다.", "INVALID_REQUEST");
        }
        return new RouteSaveKey(
                sha256(userId + ":" + idempotencyKey.toLowerCase(Locale.ROOT)), sha256(contentOf(dto)));
    }

    /** 서로 다른 내용이 같은 문자열이 되지 않도록 값마다 길이를, 목록마다 개수를 앞에 붙입니다. */
    private static String contentOf(RouteCreateRequestDto dto) {
        StringBuilder content = new StringBuilder();
        append(content, dto.getTitle());
        append(content, dto.getStartDate());
        append(content, dto.getEndDate());
        appendSize(content, dto.getPlaces());
        if (dto.getPlaces() != null) {
            for (List<RouteCreateRequestDto.SimplePlaceDto> day : dto.getPlaces()) {
                appendSize(content, day);
                if (day != null) {
                    day.forEach(place -> append(content, place.getPlaceId()));
                }
            }
        }
        // 새 값이 없으면 이 값들이 생기기 전과 해시가 같아야 이전에 보낸 저장의 재시도를 알아본다.
        RouteContent details = RouteContent.of(dto);
        if (details.hasDetails()) {
            details.days().forEach(day -> appendDay(content, day));
        }
        return content.toString();
    }

    private static void appendDay(StringBuilder content, RouteContent.Day day) {
        append(content, day.startTime());
        append(content, day.endTime());
        append(content, day.plan());
        append(content, day.lodging() == null ? null : day.lodging().placeId());
        appendCustom(content, day.lodging() == null ? null : day.lodging().custom());
        append(content, day.stops().size());
        day.stops().forEach((plan, stops) -> {
            append(content, plan);
            appendSize(content, stops);
            for (RouteContent.Stop stop : stops) {
                append(content, stop.spot().placeId());
                appendCustom(content, stop.spot().custom());
                append(content, stop.stayMin());
                append(content, stop.optional());
                appendTravel(content, stop.travel());
                appendTravel(content, stop.returnTravel());
            }
        });
    }

    private static void appendCustom(StringBuilder content, CustomPlace custom) {
        append(content, custom == null ? null : custom.name());
        append(content, custom == null ? null : custom.lat());
        append(content, custom == null ? null : custom.lng());
    }

    private static void appendTravel(StringBuilder content, Travel travel) {
        append(content, travel == null ? null : travel.mode());
        append(content, travel == null ? null : travel.min());
        append(content, travel == null ? null : travel.source());
    }

    private static void append(StringBuilder content, Object value) {
        if (value == null) {
            content.append("-;");
            return;
        }
        String text = value.toString();
        content.append(text.length()).append(':').append(text).append(';');
    }

    private static void appendSize(StringBuilder content, List<?> list) {
        content.append(list == null ? "-" : list.size()).append('[');
    }

    private static String sha256(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
