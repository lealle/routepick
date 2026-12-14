package com.example.project.member.repository;

import java.util.List;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import com.example.project.member.domain.MemberLikeRoute;
import com.example.project.member.domain.TravelUser;

@Repository
public interface MemberLikeRouteRepository extends JpaRepository<MemberLikeRoute, Long> {

    /** 좋아요 목록. 화면에 일정 제목을 쓰므로 일정(route)을 함께 가져옵니다 (좋아요 수만큼 추가 쿼리 방지). */
    @EntityGraph(attributePaths = "route")
    List<MemberLikeRoute> findByUser(TravelUser user);

    boolean existsByUserIdAndRouteId(Integer userId, Long routeId);

    void deleteByUserIdAndRouteId(Integer userId, Long routeId);
}
