package com.example.project.place.controller;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.example.project.place.domain.Place;
import com.example.project.place.dto.PlaceRequestDto;
import com.example.project.place.dto.PlaceResponseDto;
import com.example.project.place.service.PlaceResolver;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/place")
public class PlaceController {

    private final PlaceResolver placeResolver;

    /** 장소 ID 등록. Google에 없는 예제 장소를 일정에 담기 전에 씁니다. 다른 항목을 보내도 저장하지 않습니다. */
    @PostMapping
    public PlaceResponseDto savePlace(@Valid @RequestBody PlaceRequestDto dto) {
        // 같은 새 장소를 동시에 등록하면 먼저 저장된 장소를 돌려줍니다 (PlaceResolver 참고)
        Place place = placeResolver.saveOrReuse(dto.getGooglePlaceId());
        PlaceResponseDto response = new PlaceResponseDto();
        response.setId(place.getId());
        response.setGooglePlaceId(place.getGooglePlaceId());
        return response;
    }
}
