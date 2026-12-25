package com.example.project.route.dto;

import java.util.List;

import com.example.project.route.domain.CustomPlace;

/**
 * 하루에 딸린 값. 요청의 장소에는 placeId, 응답의 장소에는 googlePlaceId를 씁니다.
 *
 * @param <L> 숙소
 * @param <P> 장소
 */
public record RouteDayDto<L, P>(String startTime, String endTime, L lodging, String plan,
                                List<Plan<P>> otherPlans, List<P> spare) {

    /** 고르지 않은 안 */
    public record Plan<P>(String plan, List<P> places) {
    }

    public record LodgingRequest(String placeId, CustomPlace custom) {
    }

    public record LodgingResponse(String googlePlaceId, CustomPlace custom) {
    }
}
