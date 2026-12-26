package com.example.project.route.dto;

import java.time.LocalDate;

import com.example.project.place.domain.Place;
import com.example.project.route.domain.Route;
import com.fasterxml.jackson.annotation.JsonInclude;

import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.Setter;

/**
 * 내 일정 목록 조회 시 한 줄에 나오는 정보 DTO
 */
@Getter
@Setter
@AllArgsConstructor
public class RouteListItemDto {

    private Long routeId;
    private String title;
    private LocalDate startDate;
    private LocalDate endDate;
    private int totalDays;

    private String mainPlaceGoogleId;  // 첫 번째 장소의 Google 장소 ID. 화면이 이 ID로 사진을 새로 받음

    /**
     * 마지막 날이 끝나는 시각(그날 0시부터 센 분). 자정을 넘기면 1440보다 큽니다.
     * homeDate로 물은 당일이나 전날에 끝난 일정에만 있고, 직접 적은 값으로 알 수 없으면 응답에서 뺍니다.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Integer lastDayEndMinute;

    /**
     * Route 엔티티를 편하게 DTO로 변환하기 위한 생성자
     */
    public RouteListItemDto(Route route, Place firstPlace) {
        this.routeId = route.getId();
        this.title = route.getTitle();
        this.startDate = route.getStartDate();
        this.endDate = route.getEndDate();
        this.totalDays = route.getTotalDays();
        
        this.mainPlaceGoogleId = firstPlace != null ? firstPlace.getGooglePlaceId() : null;
    }
}
