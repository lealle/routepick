package com.example.project.member.repository;

import java.util.List;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import com.example.project.member.domain.MemberLikeRoute;
import com.example.project.member.domain.TravelUser;

@Repository
public interface MemberLikeRouteRepository extends JpaRepository<MemberLikeRoute, Long> {

    /** 좋아요 목록. 화면에 일정 제목을 쓰므로 일정과, 탈퇴했는지 볼 작성자를 함께 가져옵니다 (좋아요 수만큼 추가 쿼리 방지). */
    @EntityGraph(attributePaths = "route.user")
    List<MemberLikeRoute> findByUser(TravelUser user);

    boolean existsByUserIdAndRouteId(Integer userId, Long routeId);

    void deleteByUserIdAndRouteId(Integer userId, Long routeId);

    /** 일정 삭제 시 그 일정의 좋아요를 쿼리 한 번으로 모두 지웁니다. */
    @Modifying
    @Query("DELETE FROM MemberLikeRoute l WHERE l.route.id = :routeId")
    void deleteAllByRouteId(@Param("routeId") Long routeId);

    /** 회원이 누른 좋아요와, 그 회원의 일정에 다른 회원이 누른 좋아요를 지웁니다. */
    @Modifying
    @Query("DELETE FROM MemberLikeRoute l WHERE l.user.id = :userId"
            + " OR l.route.id IN (SELECT r.id FROM Route r WHERE r.user.id = :userId)")
    void deleteAllByMember(@Param("userId") Integer userId);
}
