package com.example.project.route.dto;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/**
 * 공개 여부 변경 요청. JSON: {@code {"isPublic": true}}
 * <p>
 * Boolean(래퍼)이라 Lombok 게터가 {@code getIsPublic()} 이 되어 JSON 키가 "isPublic" 으로 유지됩니다.
 * 값이 없으면(null) 400 입니다.
 */
@Getter
@Setter
@NoArgsConstructor
public class RouteVisibilityRequest {
    private Boolean isPublic;
}
