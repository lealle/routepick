package com.example.project.route.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.example.project.route.domain.RouteDay;

/** 읽고 쓰는 일은 Route.routeDays로 합니다. 여기에는 한꺼번에 지우는 쿼리만 둡니다. */
public interface RouteDayRepository extends JpaRepository<RouteDay, Long> {

    @Modifying
    @Query("DELETE FROM RouteDay d WHERE d.route.id IN (SELECT r.id FROM Route r WHERE r.user.id = :userId)")
    void deleteAllByMember(@Param("userId") Integer userId);
}
