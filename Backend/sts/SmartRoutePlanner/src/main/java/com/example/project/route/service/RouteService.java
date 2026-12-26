package com.example.project.route.service;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.project.global.exception.RouteEditConflictException;
import com.example.project.global.exception.RouteSaveKeyReusedException;
import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.MemberLikeRouteRepository;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.place.domain.Place;
import com.example.project.review.repository.ReviewRepository;
import com.example.project.route.domain.LastDayStop;
import com.example.project.route.domain.Route;
import com.example.project.route.domain.RouteDay;
import com.example.project.route.domain.RoutePlace;
import com.example.project.route.dto.PlaceSummaryDto;
import com.example.project.route.dto.RouteCreateRequestDto;
import com.example.project.route.dto.RouteDayDto;
import com.example.project.route.dto.RouteDayDto.LodgingResponse;
import com.example.project.route.dto.RouteDetailResponseDto;
import com.example.project.route.dto.RouteListItemDto;
import com.example.project.route.exception.RouteAccessDeniedException;
import com.example.project.route.exception.RouteAccessDeniedException.Reason;
import com.example.project.route.repository.RoutePlaceRepository;
import com.example.project.route.repository.RouteRepository;

import lombok.RequiredArgsConstructor;

/**
 * RouteService
 * 일정(Route) 관련 비즈니스 로직 처리
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class RouteService {

    private final RouteRepository routeRepository;
    private final RoutePlaceRepository routePlaceRepository;
    private final TravelUserRepository travelUserRepository;
    private final ReviewRepository reviewRepository;
    private final MemberLikeRouteRepository likeRepository;

    /**
     * 일정 생성 (DB 저장만)
     * <p>
     * 장소는 {@link com.example.project.route.service.RouteCommandService}가 트랜잭션 밖에서
     * 미리 조회·저장해서 {@code places}로 넘겨줍니다. 이 메서드 안에서는 외부 API를 부르지 않습니다.
     *
     * @param saveKey 재시도를 구분하는 값. 일정과 함께 저장되고 함께 롤백됩니다. 키 없는 요청이면 null
     */
    @Transactional
    public Long createRoute(RouteCreateRequestDto dto, Integer loginUserId, Map<String, Place> places,
                            RouteSaveKey saveKey) {

        TravelUser user = travelUserRepository.findById(loginUserId)
                .orElseThrow(() ->
                        new IllegalArgumentException("회원 없음 id=" + loginUserId));

        Route route = new Route();
        route.setUser(user);
        route.setTitle(dto.getTitle());
        route.setStartDate(dto.getStartDate());
        route.setEndDate(dto.getEndDate());
        route.setTotalDays(dto.getPlaces().size());
        if (saveKey != null) {
            route.setSaveKey(saveKey.key());
            route.setSaveHash(saveKey.hash());
        }

        Route saved = routeRepository.save(route);

        saveContent(saved, RouteContent.of(dto), places);

        return saved.getId();
    }

    /**
     * 같은 저장 요청으로 이미 만든 일정의 ID.
     *
     * @throws RouteSaveKeyReusedException 키는 같은데 내용이 다를 때
     */
    public Optional<Long> findSaved(RouteSaveKey saveKey) {
        return routeRepository.findBySaveKey(saveKey.key()).map(route -> {
            if (!saveKey.hash().equals(route.getSaveHash())) {
                throw new RouteSaveKeyReusedException();
            }
            return route.getId();
        });
    }

    /**
     * 일정 상세 조회 (최종 수정본) // 수정 3번함... 
     * <p>
     * 공개 일정은 누구나, 비공개 일정은 작성자만 볼 수 있습니다.
     * 권한이 없으면 장소를 조회하기 전에 {@link RouteAccessDeniedException} 을 던집니다.
     *
     * @param viewerId 로그인 사용자 ID, 비로그인이면 null
     */
    public RouteDetailResponseDto getRouteDetail(Long routeId, Integer viewerId) {

        // 1. Route(일정) 본체 조회
        Route route = routeRepository.findById(routeId)
                .orElseThrow(() -> new IllegalArgumentException("Route not found id=" + routeId));
        RouteReadPolicy.checkReadable(route, viewerId);

        // 2. RoutePlace(연결정보) 조회 
        // ★ 핵심 1: DB에서 가져올 때 이미 dayIndex, orderIndex 순으로 정렬되어 옴
        List<RoutePlace> routePlaces =
                routePlaceRepository.findByRouteIdOrderByDayIndexAscOrderIndexAsc(routeId);

        // 3. 날짜와 안(A, B, C, 남은 장소)마다 모으기
        Map<Integer, Map<String, List<PlaceSummaryDto>>> byDay = new HashMap<>();
        for (RoutePlace rp : routePlaces) {
            byDay.computeIfAbsent(rp.getDayIndex(), day -> new TreeMap<>())
                    .computeIfAbsent(rp.getPlan(), plan -> new ArrayList<>()).add(summaryOf(rp));
        }
        Map<Integer, RouteDay> dayInfo = route.getRouteDays().stream()
                .collect(Collectors.toMap(RouteDay::getDayIndex, Function.identity()));

        // 4. 1일차부터 총 일수(totalDays)까지 고른 안과 나머지로 나누기 (빈 날짜 포함)
        List<List<PlaceSummaryDto>> places2d = new ArrayList<>();
        List<RouteDayDto<LodgingResponse, PlaceSummaryDto>> days = new ArrayList<>();
        for (int i = 1; i <= route.getTotalDays(); i++) {
            Map<String, List<PlaceSummaryDto>> plans = byDay.getOrDefault(i, new TreeMap<>());
            RouteDay info = dayInfo.getOrDefault(i, new RouteDay(route, i));
            for (String plan : info.getPlans().split("")) {
                plans.putIfAbsent(plan, List.of()); // 장소가 없는 안
            }
            places2d.add(Objects.requireNonNullElse(plans.remove(info.getPlan()), List.of()));
            List<PlaceSummaryDto> spare = Objects.requireNonNullElse(plans.remove(RoutePlace.SPARE), List.of());
            days.add(new RouteDayDto<>(info.getStartTime(), info.getEndTime(), lodgingOf(info), info.getPlan(),
                    plans.entrySet().stream().map(plan -> new RouteDayDto.Plan<>(plan.getKey(), plan.getValue())).toList(),
                    spare));
        }

        // 5. 최종 반환
        return new RouteDetailResponseDto(
                route.getId(),
                route.getUser().getId().longValue(),
                route.getTitle(),
                route.getStartDate(),
                route.getEndDate(),
                places2d, // ★ Place 객체 데이터가 담긴 2차원 리스트
                route.isPublic(),
                route.getEditVersion(),
                days
        );
    }

    /** 이름, 주소, 좌표, 평점은 저장하지 않는다. 화면이 googlePlaceId로 새로 받는다. 직접 찍은 장소만 이름과 좌표가 있다. */
    private static PlaceSummaryDto summaryOf(RoutePlace rp) {
        PlaceSummaryDto dto = new PlaceSummaryDto();
        if (rp.getPlace() != null) {
            dto.setId(rp.getPlace().getId());
            dto.setGooglePlaceId(rp.getPlace().getGooglePlaceId());
        }
        dto.setOrderIndex(rp.getOrderIndex());
        dto.setCustom(rp.getCustom());
        dto.setStayMin(rp.getStayMin());
        dto.setOptional(rp.isOptional());
        dto.setTravel(rp.getTravel());
        dto.setReturnTravel(rp.getReturnTravel());
        return dto;
    }

    private static LodgingResponse lodgingOf(RouteDay day) {
        Place place = day.getLodgingPlace();
        return place == null && day.getLodgingCustom() == null ? null
                : new LodgingResponse(place == null ? null : place.getGooglePlaceId(), day.getLodgingCustom());
    }
    
    
    

    /**
     * 특정 회원의 일정 목록 조회
     */
    public List<RouteListItemDto> getRoutesByMember(Long memberId) {

        List<Route> routes =
                routeRepository.findAllByUser_Id(memberId.intValue());
        if (routes.isEmpty()) {
            return List.of();
        }

        // 일정마다 첫 장소를 따로 조회하면 일정 수만큼 쿼리가 늘어납니다(N+1).
        // 모든 일정의 Google 장소를 한 번에 순서대로 가져와 일정별 첫 장소만 고릅니다.
        List<Long> routeIds = routes.stream().map(Route::getId).toList();
        Map<Long, Place> firstPlaceByRoute = new HashMap<>();
        for (RoutePlace rp : routePlaceRepository.findAllWithPlaceByRouteIds(routeIds)) {
            firstPlaceByRoute.putIfAbsent(rp.getRoute().getId(), rp.getPlace());
        }

        return routes.stream()
                .map(route -> new RouteListItemDto(route, firstPlaceByRoute.get(route.getId())))
                .collect(Collectors.toList());
    }

    /**
     * 특정 회원의 일정 목록에, homeDate 당일이나 전날에 끝난 일정이면 마지막 날이 끝나는 시각을 더합니다.
     * 그런 일정이 없으면 쿼리를 더하지 않고, 있으면 일정 수와 관계없이 한 번만 더합니다.
     */
    public List<RouteListItemDto> getRoutesByMember(Long memberId, LocalDate homeDate) {
        List<RouteListItemDto> items = getRoutesByMember(memberId);
        Map<Long, Integer> lastDays = new HashMap<>();
        for (RouteListItemDto item : items) {
            LocalDate end = item.getEndDate();
            int lastDay = periodDays(item.getStartDate(), end);
            if (lastDay > 0 && (end.equals(homeDate) || end.plusDays(1).equals(homeDate))) {
                lastDays.put(item.getRouteId(), lastDay);
            }
        }
        if (lastDays.isEmpty()) {
            return items;
        }
        Map<Long, List<LastDayStop>> stops = routePlaceRepository
                .findLastDayStops(lastDays.keySet(), Set.copyOf(lastDays.values())).stream()
                .filter(stop -> lastDays.get(stop.routeId()) == stop.dayIndex())
                .collect(Collectors.groupingBy(LastDayStop::routeId));
        for (RouteListItemDto item : items) {
            if (stops.containsKey(item.getRouteId())) {
                item.setLastDayEndMinute(LastDayStop.endMinute(stops.get(item.getRouteId())));
            }
        }
        return items;
    }

   
    /**
     * 일정 수정 (최종 수정본)
     *
     * @throws RouteEditConflictException 화면이 일정을 연 뒤 다른 곳에서 먼저 고쳤을 때. 저장된 내용은 그대로 둡니다.
     */
    @Transactional
    public void updateRoute(Long routeId, RouteCreateRequestDto dto, Integer loginUserId,
                            Map<String, Place> places) {

        // 1. 기존 일정 조회 및 기본 정보 업데이트
        Route route = routeRepository.findByIdForUpdate(routeId)
                .orElseThrow(() -> new IllegalArgumentException("Route not found id=" + routeId));
        checkOwner(route, loginUserId);
        RouteContent content = RouteContent.of(dto);
        if (dto.getDays() == null) {
            // 날짜별 값을 모르는 요청이면 저장된 값을 그대로 다시 저장한다.
            content = savedContent(route).withPlacesOf(content);
            places = withSavedPlaces(route, places);
        }
        if (dto.getEditVersion() != null && dto.getEditVersion() != route.getEditVersion()) {
            if (isSaved(route, dto, content)) {
                return; // 저장한 뒤 응답을 잃고 다시 보낸 같은 내용
            }
            throw new RouteEditConflictException();
        }
        checkNoMissingDays(route, dto);

        route.setEditVersion(route.getEditVersion() + 1);
        route.setTitle(dto.getTitle());
        route.setStartDate(dto.getStartDate());
        route.setEndDate(dto.getEndDate());
        route.setTotalDays(dto.getPlaces().size());

        // 2. 기존 장소들 모두 삭제 (Delete All)
        routePlaceRepository.deleteByRouteId(routeId);

        // 3. 새 장소 목록 다시 등록 (Insert All) - createRoute와 동일한 로직 적용
        saveContent(route, content, places);
    }

    private RouteContent savedContent(Route route) {
        return RouteContent.of(route.getTotalDays(),
                routePlaceRepository.findByRouteIdOrderByDayIndexAscOrderIndexAsc(route.getId()), route.getRouteDays());
    }

    private Map<String, Place> withSavedPlaces(Route route, Map<String, Place> places) {
        Map<String, Place> all = new HashMap<>(places);
        Stream.concat(
                routePlaceRepository.findByRouteIdOrderByDayIndexAscOrderIndexAsc(route.getId()).stream().map(RoutePlace::getPlace),
                route.getRouteDays().stream().map(RouteDay::getLodgingPlace))
                .filter(Objects::nonNull).forEach(place -> all.putIfAbsent(place.getGooglePlaceId(), place));
        return all;
    }

    /** 날짜별 장소와 값을 저장합니다. 장소는 미리 조회해 둔 것을 쓰고, 일정에 있던 장소 줄은 먼저 지운 상태여야 합니다. */
    private void saveContent(Route route, RouteContent content, Map<String, Place> places) {
        List<RouteDay> saved = route.getRouteDays();
        saved.removeIf(day -> day.getDayIndex() > content.days().size() || content.days().get(day.getDayIndex() - 1).isPlain());
        for (int i = 0; i < content.days().size(); i++) {
            RouteContent.Day day = content.days().get(i);
            int dayIndex = i + 1;
            if (!day.isPlain()) {
                RouteDay row = saved.stream().filter(d -> d.getDayIndex() == dayIndex).findFirst().orElseGet(() -> {
                    RouteDay added = new RouteDay(route, dayIndex);
                    saved.add(added);
                    return added;
                });
                row.setStartTime(day.startTime());
                row.setEndTime(day.endTime());
                row.setPlan(day.plan());
                row.setPlans(day.plans());
                row.setLodgingPlace(day.lodging() == null ? null : placeOf(day.lodging(), places));
                row.setLodgingCustom(day.lodging() == null ? null : day.lodging().custom());
            }
            day.stops().forEach((plan, stops) -> {
                int orderIndex = 1;
                for (RouteContent.Stop stop : stops) {
                    RoutePlace rp = new RoutePlace();
                    rp.setRoute(route);
                    rp.setPlace(placeOf(stop.spot(), places));
                    rp.setCustom(stop.spot().custom());
                    rp.setDayIndex(dayIndex);
                    rp.setOrderIndex(orderIndex++);
                    rp.setPlan(plan);
                    rp.setStayMin(stop.stayMin());
                    rp.setOptional(stop.optional());
                    rp.setTravel(stop.travel());
                    rp.setReturnTravel(stop.returnTravel());
                    routePlaceRepository.save(rp);
                }
            });
        }
    }

    /**
     * 일정 삭제. 다른 회원이 남긴 리뷰와 좋아요도 함께 지웁니다. 하나라도 실패하면 모두 되돌립니다.
     */
    @Transactional
    public void deleteRoute(Long routeId, Integer loginUserId) {
        Route route = routeRepository.findById(routeId)
                .orElseThrow(() -> new IllegalArgumentException("Route not found id=" + routeId));
        checkOwner(route, loginUserId);

        likeRepository.deleteAllByRouteId(routeId);
        reviewRepository.deleteAllByRouteId(routeId);
        routePlaceRepository.deleteByRouteId(routeId);
        routeRepository.deleteById(routeId);
    }

    /**
     * 공개 여부 변경 (작성자만). '공유하기'를 누르면 공개로 바뀝니다.
     *
     * @return 바뀐 뒤 공개 여부
     */
    @Transactional
    public boolean changeVisibility(Long routeId, Integer loginUserId, boolean isPublic) {
        Route route = routeRepository.findById(routeId)
                .orElseThrow(() -> new IllegalArgumentException("Route not found id=" + routeId));
        if (!RouteReadPolicy.isOwner(route, loginUserId)) {
            throw new RouteAccessDeniedException(Reason.NOT_OWNER);
        }
        route.setPublic(isPublic);
        return route.isPublic();
    }

    /**
     * 수정 전에 작성자인지 먼저 확인합니다 (읽기 트랜잭션).
     * 작성자가 아니면 Google API를 부르기 전에 거절해 외부 호출 비용을 쓰지 않습니다.
     * 작성자 번호만 필요하므로 일정 엔티티는 읽지 않습니다.
     */
    public void checkOwner(Long routeId, Integer loginUserId) {
        Integer ownerId = routeRepository.findOwnerId(routeId)
                .orElseThrow(() -> new IllegalArgumentException("Route not found id=" + routeId));
        checkOwner(ownerId, loginUserId);
    }

    /** 요청한 제목, 기간, 날짜별 장소와 값이 저장된 것과 같은지. */
    private boolean isSaved(Route route, RouteCreateRequestDto dto, RouteContent content) {
        return Objects.equals(route.getTitle(), dto.getTitle())
                && Objects.equals(route.getStartDate(), dto.getStartDate())
                && Objects.equals(route.getEndDate(), dto.getEndDate())
                && content.equals(savedContent(route));
    }

    /**
     * 장소 배열에서 빠진 날에 저장된 장소가 있고, 일부러 줄인 것인지 알 수 없으면 거절합니다.
     * 수정은 기존 장소를 모두 지우고 다시 넣기 때문에, 그대로 두면 그 장소들이 조용히 사라집니다.
     * 유효한 시작·종료일로 기간을 줄인 요청이면 줄인 기간 안의 날만, 아니면 저장된 모든 날을 확인합니다.
     */
    private void checkNoMissingDays(Route route, RouteCreateRequestDto dto) {
        int sentDays = dto.getPlaces().size();
        int requestedPeriod = periodDays(dto.getStartDate(), dto.getEndDate());
        int savedPeriod = periodDays(route.getStartDate(), route.getEndDate());
        if (savedPeriod == 0) {
            savedPeriod = route.getTotalDays();
        }
        boolean shortened = requestedPeriod > 0 && requestedPeriod < savedPeriod;
        int lastDayToKeep = shortened ? requestedPeriod : Math.max(requestedPeriod, route.getTotalDays());
        if (sentDays < lastDayToKeep
                && (route.getRouteDays().stream().anyMatch(d -> d.getDayIndex() > sentDays && d.getDayIndex() <= lastDayToKeep)
                || routePlaceRepository.existsByRouteIdAndDayIndexBetween(route.getId(), sentDays + 1, lastDayToKeep))) {
            throw new IllegalArgumentException("장소나 날짜별 정보가 저장된 날이 빠져 있어 저장하지 않았습니다. "
                    + lastDayToKeep + "일치가 필요한데 " + sentDays + "일치만 받았습니다.");
        }
    }

    /** 시작일과 종료일을 모두 포함한 일수. 날짜가 없거나 거꾸로면 0입니다. */
    private static int periodDays(LocalDate start, LocalDate end) {
        if (start == null || end == null || end.isBefore(start)) {
            return 0;
        }
        return (int) ChronoUnit.DAYS.between(start, end) + 1;
    }

    private Place placeOf(RouteContent.Spot spot, Map<String, Place> places) {
        return spot.placeId() == null ? null : requirePlace(places, spot.placeId());
    }

    private Place requirePlace(Map<String, Place> places, String googlePlaceId) {
        Place place = places.get(googlePlaceId);
        if (place == null) {
            throw new IllegalStateException("미리 조회되지 않은 장소입니다. placeId=" + googlePlaceId);
        }
        return place;
    }

    /** 일정 작성자만 수정·삭제할 수 있습니다. */
    private void checkOwner(Route route, Integer loginUserId) {
        checkOwner(route.getUser() != null ? route.getUser().getId() : null, loginUserId);
    }

    private void checkOwner(Integer ownerId, Integer loginUserId) {
        if (!Objects.equals(ownerId, loginUserId)) {
            throw new AccessDeniedException("본인이 만든 일정만 수정·삭제할 수 있습니다.");
        }
    }
}
