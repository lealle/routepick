package com.example.project.place.dto;

import lombok.Getter;
import lombok.Setter;

/** 저장된 장소. 이름, 주소, 좌표, 평점은 저장하지 않으므로 화면이 googlePlaceId로 새로 받습니다. */
@Getter
@Setter
public class PlaceResponseDto {

    private Long id;
    private String googlePlaceId;
}
