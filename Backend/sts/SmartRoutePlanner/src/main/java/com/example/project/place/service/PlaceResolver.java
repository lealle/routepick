package com.example.project.place.service;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

import org.springframework.stereotype.Component;

import com.example.project.global.exception.PlaceApiException;
import com.example.project.place.domain.Place;
import com.example.project.place.dto.PlaceRequestDto;

import lombok.RequiredArgsConstructor;

/**
 * googlePlaceId → Place 엔티티 변환기.
 * <p>
 * <b>일부러 트랜잭션을 걸지 않습니다.</b> 예전에는 일정 저장 트랜잭션 안에서 장소마다 Google API를 불러
 * Google이 느려지면 그동안 DB 커넥션을 계속 잡고 있었습니다(커넥션 풀 고갈 위험).
 * 지금은 순서를 이렇게 나눕니다.
 * <ol>
 *   <li>DB에 이미 있는 장소를 IN 쿼리 한 번으로 조회 (짧은 읽기 트랜잭션)</li>
 *   <li>없는 장소만 Google에서 조회 (트랜잭션 없음, 타임아웃·재시도·서킷 브레이커 적용)</li>
 *   <li>새 장소를 저장 (장소별 짧은 쓰기 트랜잭션)</li>
 * </ol>
 * 같은 placeId가 일정에 여러 번 나와도 Google 호출은 한 번입니다.
 */
@Component
@RequiredArgsConstructor
public class PlaceResolver {

    private final PlaceService placeService;
    private final GooglePlacesClient googlePlacesClient;

    public Map<String, Place> resolveAll(Collection<String> googlePlaceIds) {
        Set<String> ids = new LinkedHashSet<>();
        for (String id : googlePlaceIds) {
            if (id == null || id.isBlank()) {
                throw new IllegalArgumentException("placeId가 비어 있습니다.");
            }
            ids.add(id);
        }

        Map<String, Place> resolved = new LinkedHashMap<>();
        for (Place p : placeService.findByGooglePlaceIds(ids)) {
            resolved.put(p.getGooglePlaceId(), p);
        }

        for (String id : ids) {
            if (resolved.containsKey(id)) {
                continue;
            }
            PlaceRequestDto dto = googlePlacesClient.fetchPlaceDetails(id);
            if (dto == null || dto.getLat() == 0 || dto.getLng() == 0) {
                throw new PlaceApiException("Google Place Details 좌표 정보 없음 placeId=" + id);
            }
            resolved.put(id, placeService.savePlace(dto));
        }
        return resolved;
    }

    public Place resolve(String googlePlaceId) {
        return resolveAll(Set.of(googlePlaceId)).get(googlePlaceId);
    }
}
