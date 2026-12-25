package com.example.project.route.dto;

import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDate;
import java.util.List;

import com.example.project.route.dto.RouteDayDto.LodgingResponse;

/**
 * RouteDetailResponseDto
 * ---------------------------------------
 * 일정 상세 조회 응답 DTO.
 *
 * 포함 정보:
 *  - routeId: 일정 PK
 *  - memberId: 작성자 ID
 *  - title, startDate, endDate
 *  - days: DayItineraryDto 리스트 (일자별 장소 리스트)
 *  - isPublic: 공개 여부 (true 면 공유 링크로 누구나 볼 수 있음)
 */
@Getter
@Setter
@AllArgsConstructor
public class RouteDetailResponseDto {


	private Long routeId;   
    private Long memberId;
    private String title;
    private LocalDate startDate;
    private LocalDate endDate;
    private List<List<PlaceSummaryDto>> places;
    /** Boolean(래퍼)이라 JSON 키가 "isPublic" 입니다. */
    private Boolean isPublic;
    /** 수정할 때 그대로 돌려보내는 값. 그사이 다른 창에서 고쳤는지 비교합니다. */
    private long editVersion;
    /** places와 같은 순서의 날짜별 값. places에는 고른 안만 있습니다. */
    private List<RouteDayDto<LodgingResponse, PlaceSummaryDto>> days;
    }
