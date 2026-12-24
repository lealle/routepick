package com.example.project.place.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

import com.example.project.place.domain.Place;

public interface PlaceRepository extends JpaRepository<Place, Long> {

    Optional<Place> findByGooglePlaceId(String googlePlaceId);

    /** 일정 저장 시 이미 DB에 있는 장소를 한 번에 조회 (장소마다 select 하지 않도록) */
    List<Place> findByGooglePlaceIdIn(Collection<String> googlePlaceIds);
}
