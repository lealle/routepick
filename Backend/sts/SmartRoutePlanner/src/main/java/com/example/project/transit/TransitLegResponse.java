package com.example.project.transit;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * 한 구간의 조회 결과.
 *
 * @param status    found(찾음), none(결과 없음), off(기능이 꺼짐)
 * @param min       걷는 시간을 포함한 이동 시간(분)
 * @param transfers 환승 횟수
 * @param lines     타는 노선 이름
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record TransitLegResponse(String status, Integer min, Integer transfers, List<String> lines, String source) {

    static TransitLegResponse found(int min, int transfers, List<String> lines) {
        return new TransitLegResponse("found", min, transfers, lines, "transitous");
    }

    static TransitLegResponse none() {
        return new TransitLegResponse("none", null, null, null, null);
    }

    static TransitLegResponse off() {
        return new TransitLegResponse("off", null, null, null, null);
    }
}
