package com.example.project.route.dto;

import com.example.project.place.dto.PlaceResponseDto;
import com.example.project.route.domain.CustomPlace;
import com.example.project.route.domain.Travel;

import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/**
 * 응답에서 사용하는 장소 요약 정보 DTO
 */
@Getter
@Setter
@AllArgsConstructor
@NoArgsConstructor
public class PlaceSummaryDto extends PlaceResponseDto {

	private int orderIndex;
	/** 직접 찍은 장소의 이름과 위치. Google 장소면 null이고 googlePlaceId가 있습니다. */
	private CustomPlace custom;
	private Integer stayMin;
	private boolean optional;
	private Travel travel;
	private Travel returnTravel;
}
