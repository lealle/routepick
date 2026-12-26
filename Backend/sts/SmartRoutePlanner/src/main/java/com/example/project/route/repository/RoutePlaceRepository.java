package com.example.project.route.repository;

import java.util.Collection;
import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.example.project.route.domain.LastDayStop;
import com.example.project.route.domain.RoutePlace;

/**
 * RoutePlace 엔티티용 JPA Repository
 */
public interface RoutePlaceRepository extends JpaRepository<RoutePlace, Long> {


	// [변경 전]
    // List<RoutePlace> findByRouteIdOrderByDayIndexAscOrderIndexAsc(Long routeId);

    // [변경 후] JOIN FETCH 사용
	// 일정 조회 1번 + 장소 조회 N번 발생. 수정 후: 일정+장소 한 방에 조회.
    // 고르지 않은 안과 직접 찍은 장소(place가 없음)도 모두 돌려준다.
    @Query("SELECT rp FROM RoutePlace rp LEFT JOIN FETCH rp.place WHERE rp.route.id = :routeId ORDER BY rp.dayIndex ASC, rp.orderIndex ASC")
    List<RoutePlace> findByRouteIdOrderByDayIndexAscOrderIndexAsc(@Param("routeId") Long routeId);
    
    /**
     * 특정 일정에 속한 모든 RoutePlace 삭제 (일정 수정/삭제 시 사용)
     */
    void deleteByRouteId(Long routeId);

    /** firstDay일차부터 lastDay일차까지 저장된 장소가 하나라도 있는지 확인. 고르지 않은 안의 장소도 셉니다. */
    boolean existsByRouteIdAndDayIndexBetween(Long routeId, int firstDay, int lastDay);
    
    /**
     * 여러 일정에서 고른 안의 Google 장소를 한 번에 순서대로 조회 (목록 화면의 대표 장소용).
     * 일정마다 따로 조회하던 것을 IN 한 번으로 바꿉니다.
     */
    @Query("SELECT rp FROM RoutePlace rp JOIN FETCH rp.place "
            + "WHERE rp.route.id IN :routeIds "
            + "AND rp.plan = COALESCE((SELECT d.plan FROM RouteDay d WHERE d.route = rp.route AND d.dayIndex = rp.dayIndex), 'A') "
            + "ORDER BY rp.route.id ASC, rp.dayIndex ASC, rp.orderIndex ASC")
    List<RoutePlace> findAllWithPlaceByRouteIds(@Param("routeIds") List<Long> routeIds);

    /** 시작 시각을 적은 날의 고른 안 장소를 일정마다 순서대로 조회. 직접 찍은 장소도 있고, dayIndexes 중 어느 날인지는 부르는 쪽이 고릅니다. */
    @Query("SELECT new com.example.project.route.domain.LastDayStop(rp.route.id, rp.dayIndex, rp.stayMin, "
            + "rp.travel.source, rp.travel.min, d.startTime, d.endTime, "
            + "CASE WHEN before.lodgingPlace.id IS NOT NULL OR before.lodgingCustom.name IS NOT NULL THEN 1 ELSE 0 END) "
            + "FROM RoutePlace rp "
            + "JOIN RouteDay d ON d.route = rp.route AND d.dayIndex = rp.dayIndex AND d.plan = rp.plan "
            + "LEFT JOIN RouteDay before ON before.route = rp.route AND before.dayIndex = rp.dayIndex - 1 "
            + "WHERE rp.route.id IN :routeIds AND rp.dayIndex IN :dayIndexes AND d.startTime IS NOT NULL "
            + "ORDER BY rp.route.id ASC, rp.orderIndex ASC")
    List<LastDayStop> findLastDayStops(@Param("routeIds") Collection<Long> routeIds,
                                       @Param("dayIndexes") Collection<Integer> dayIndexes);

    @Modifying
    @Query("DELETE FROM RoutePlace rp WHERE rp.route.id IN (SELECT r.id FROM Route r WHERE r.user.id = :userId)")
    void deleteAllByMember(@Param("userId") Integer userId);
}
