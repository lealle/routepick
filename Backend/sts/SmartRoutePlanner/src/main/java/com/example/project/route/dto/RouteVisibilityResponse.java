package com.example.project.route.dto;

import lombok.AllArgsConstructor;
import lombok.Getter;

/** 공개 여부 변경 결과. JSON: {@code {"isPublic": true}} */
@Getter
@AllArgsConstructor
public class RouteVisibilityResponse {
    private Boolean isPublic;
}
