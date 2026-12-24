package com.example.project.place.service;

import java.util.Collection;
import java.util.List;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.project.place.domain.Place;
import com.example.project.place.repository.PlaceRepository;

import lombok.RequiredArgsConstructor;

/** 장소 ID의 저장과 조회. DB 작업만 하고, 외부 API 호출은 {@link PlaceResolver}가 트랜잭션 밖에서 합니다. */
@Service
@RequiredArgsConstructor
@Transactional
public class PlaceService {

    private final PlaceRepository placeRepository;

    /** 같은 장소 ID가 이미 있으면 그 줄을 돌려줍니다. */
    public Place savePlace(String googlePlaceId) {
        return placeRepository.findByGooglePlaceId(googlePlaceId).orElseGet(() -> {
            Place place = new Place();
            place.setGooglePlaceId(googlePlaceId);
            return placeRepository.save(place);
        });
    }

    /** googlePlaceId 목록 중 DB에 이미 있는 장소만 조회 (외부 API 호출 없음) */
    @Transactional(readOnly = true)
    public List<Place> findByGooglePlaceIds(Collection<String> googlePlaceIds) {
        if (googlePlaceIds.isEmpty()) {
            return List.of();
        }
        return placeRepository.findByGooglePlaceIdIn(googlePlaceIds);
    }
}
