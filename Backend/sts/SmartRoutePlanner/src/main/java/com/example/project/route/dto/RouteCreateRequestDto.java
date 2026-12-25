package com.example.project.route.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDate;
import java.util.List;

import com.example.project.route.domain.CustomPlace;
import com.example.project.route.domain.Travel;
import com.example.project.route.dto.RouteDayDto.LodgingRequest;

/**
 * RouteCreateRequestDto
 * ---------------------------------------
 * 일정 생성 요청에서 사용되는 DTO.
 *
 * 구조:
 *  - memberId: 작성한 유저 ID
 *  - title: 제목
 *  - startDate, endDate: 일정 기간
 *  - places: 2차원 리스트 (일자별 장소 목록)
 *
 * 예시:
[
      {
        "placeId": "ChIJN1t_tDeuEmsRUsoyG83frY4",
        "placeName": "구글 본사"
      },
      {
        "placeId": "ChIJd8BlQ2BZWjQR7MVog8S_vS0",
        "placeName": "블루보틀 커피"
      }
    ],
    [
      {
        "placeId": "ChIJKxjxuaNlfjQR3RGugZeQytk",
        "placeName": "금문교"
      }
    ],
    []
 */
@Data
@NoArgsConstructor
public class RouteCreateRequestDto {

    private Long memberId;                 // 일정 작성자
    private String title;                  // 일정 제목
    private LocalDate startDate;           // 시작일
    private LocalDate endDate;             // 종료일
    private Long editVersion;              // 수정할 때만: 화면이 열 때 받은 버전. null이면 확인하지 않고 덮어씀

    /**
     * 2차원 배열 형태의 일정 정보 (일자별 장소 목록)
     * 예: places.get(0) = 1일차 리스트
     */
    private List<List<SimplePlaceDto>> places;

    /** places와 같은 순서의 날짜별 값. 없으면 새 일정은 기본값, 수정은 저장된 값을 그대로 둡니다. */
    private List<RouteDayDto<LodgingRequest, SimplePlaceDto>> days;

    /**
     * 일정 생성 시 장소 하나를 표현하는 DTO
     */
    @Data
    @NoArgsConstructor
    public static class SimplePlaceDto {
        private String placeId;
        private String placeName;
        private CustomPlace custom;            // 지도에서 직접 찍은 장소. placeId와 둘 중 하나만 있음
        private Integer stayMin;               // 머무는 시간(분)
        private boolean optional;              // 선택 장소면 true
        private Travel travel;                 // 앞 장소(그날 첫 장소면 전날 숙소)에서 오는 이동
        private Travel returnTravel;           // 그날 마지막 장소에서 숙소로 가는 이동
    }
}