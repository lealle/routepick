package com.example.project.transit;

import java.time.LocalDateTime;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;

/** @param departAt 떠나는 곳의 현지 시각. 일본과 한국만 다루므로 UTC+9로 봅니다 */
public record TransitLegRequest(@NotNull @Valid Point from, @NotNull @Valid Point to, @NotNull LocalDateTime departAt) {

    public record Point(
            @NotNull @DecimalMin("-90") @DecimalMax("90") Double lat,
            @NotNull @DecimalMin("-180") @DecimalMax("180") Double lng) {
    }
}
