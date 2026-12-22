package com.example.project.global.controller.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/**
 * POST /api/maps/route-steps 요청 본문.
 * 프론트(RoutesStepsPolyline.jsx)가 보내는 모양:
 * {"origin":{"lat":..,"lng":..},"destination":{"lat":..,"lng":..},"travelMode":"WALK","languageCode":"ko-KR"}
 */
public record RouteStepsRequest(
        @NotNull @Valid LatLng origin,
        @NotNull @Valid LatLng destination,
        // Google Routes API v2 RouteTravelMode 중 실제 경로 계산에 쓰는 값만 허용
        @Pattern(regexp = "^(WALK|DRIVE|BICYCLE|TRANSIT|TWO_WHEELER)$") String travelMode,
        @Pattern(regexp = "^[a-z]{2}(-[A-Z]{2})?$") String languageCode) {

    public static final String DEFAULT_TRAVEL_MODE = "WALK";
    public static final String DEFAULT_LANGUAGE_CODE = "ko-KR";

    public String travelModeOrDefault() {
        return travelMode != null ? travelMode : DEFAULT_TRAVEL_MODE;
    }

    public String languageCodeOrDefault() {
        return languageCode != null ? languageCode : DEFAULT_LANGUAGE_CODE;
    }

    public record LatLng(
            @NotNull @DecimalMin("-90.0") @DecimalMax("90.0") Double lat,
            @NotNull @DecimalMin("-180.0") @DecimalMax("180.0") Double lng) {
    }
}
