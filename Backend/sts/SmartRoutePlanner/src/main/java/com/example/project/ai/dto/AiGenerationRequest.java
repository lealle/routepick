package com.example.project.ai.dto;

import java.util.List;
import java.util.TreeSet;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

/**
 * AI 일정 생성 조건. FastAPI의 TripRequest(destination, days, tags)와 같은 모양입니다.
 * 크기 제한은 비용이 드는 AI 호출에 아주 큰 입력이 들어가는 것을 막기 위한 것입니다.
 */
public record AiGenerationRequest(
        @NotEmpty @Size(max = 5) List<@NotBlank @Size(max = 50) String> destination,
        @Min(1) @Max(AiGenerationRequest.MAX_DAYS) int days,
        @Size(max = 10) List<@NotBlank @Size(max = 30) String> tags) {

    /** 일정 일수 상한. /optimize 검사와 AI 서버(modules/days.py)도 같은 값을 씁니다. */
    public static final int MAX_DAYS = 10;

    /**
     * 같은 조건이면 같은 모양이 되도록 정리합니다: 공백 제거, 태그는 중복 제거 후 정렬.
     * 지역 순서는 일정에 영향을 줄 수 있어 그대로 둡니다.
     */
    public AiGenerationRequest normalized() {
        List<String> regions = destination.stream().map(String::strip).toList();
        List<String> sortedTags = tags == null ? List.of()
                : List.copyOf(new TreeSet<>(tags.stream().map(String::strip).toList()));
        return new AiGenerationRequest(regions, days, sortedTags);
    }
}
