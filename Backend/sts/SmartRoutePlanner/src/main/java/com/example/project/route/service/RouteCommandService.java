package com.example.project.route.service;

import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.stereotype.Service;

import com.example.project.place.domain.Place;
import com.example.project.place.service.PlaceResolver;
import com.example.project.route.dto.RouteCreateRequestDto;

import lombok.RequiredArgsConstructor;

/**
 * 일정 생성·수정의 진입점.
 * <p>
 * <b>트랜잭션을 걸지 않는 클래스입니다.</b> 외부 API(Google Places) 호출과 DB 쓰기를 나누기 위해
 * <ol>
 *   <li>(수정만) 작성자 확인 — 짧은 읽기 트랜잭션</li>
 *   <li>장소 조회 — 트랜잭션 없음, 외부 API 호출은 여기서만</li>
 *   <li>일정 저장 — {@link RouteService}의 쓰기 트랜잭션, 외부 호출 없음</li>
 * </ol>
 * 순서로 부릅니다. 같은 클래스 안에서 {@code @Transactional} 메서드를 부르면 프록시를 거치지 않아
 * 트랜잭션이 적용되지 않으므로, 트랜잭션 경계는 별도 빈(RouteService)에 둡니다.
 */
@Service
@RequiredArgsConstructor
public class RouteCommandService {

    private final RouteService routeService;
    private final PlaceResolver placeResolver;

    public Long createRoute(RouteCreateRequestDto dto, Integer loginUserId) {
        Map<String, Place> places = placeResolver.resolveAll(placeIdsOf(dto));
        return routeService.createRoute(dto, loginUserId, places);
    }

    public void updateRoute(Long routeId, RouteCreateRequestDto dto, Integer loginUserId) {
        routeService.checkOwner(routeId, loginUserId);
        Map<String, Place> places = placeResolver.resolveAll(placeIdsOf(dto));
        // 저장 트랜잭션 안에서도 작성자를 다시 확인합니다 (조회와 저장 사이에 바뀌었을 수 있음).
        routeService.updateRoute(routeId, dto, loginUserId, places);
    }

    static List<String> placeIdsOf(RouteCreateRequestDto dto) {
        if (dto.getPlaces() == null) {
            return List.of();
        }
        return dto.getPlaces().stream()
                .filter(Objects::nonNull)
                .flatMap(List::stream)
                .map(RouteCreateRequestDto.SimplePlaceDto::getPlaceId)
                .toList();
    }
}
