package com.example.project.review.repository;

import com.example.project.review.domain.Review;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

/**
 * Review 엔티티용 Repository.
 *
 * Route와 dayIndex를 기준으로 리뷰 목록을 조회하거나
 * 특정 Route에 속한 모든 리뷰를 삭제하는 기능을 제공한다.
 */
public interface ReviewRepository extends JpaRepository<Review, Long> {

    /**
     * 특정 일정(Route)과 특정 일차에 대한 리뷰 목록을
     * 작성 시간 기준 오름차순으로 조회한다.
     */
    @EntityGraph(attributePaths = "user") // 작성자 닉네임을 함께 가져옴 (리뷰 수만큼 추가 쿼리 방지)
    List<Review> findByRoute_IdAndDayIndexOrderByCreatedAtAsc(Long routeId, int dayIndex);

    /**
     * 특정 일정(Route)에 속한 리뷰 전체 삭제 (Route 삭제 시 사용).
     * 리뷰를 하나씩 불러오지 않고 쿼리 한 번으로 지운다.
     */
    @Modifying
    @Query("DELETE FROM Review r WHERE r.route.id = :routeId")
    void deleteAllByRouteId(@Param("routeId") Long routeId);

    /** 회원이 쓴 리뷰와, 그 회원의 일정에 다른 회원이 쓴 리뷰를 지운다. */
    @Modifying
    @Query("DELETE FROM Review v WHERE v.user.id = :userId"
            + " OR v.route.id IN (SELECT r.id FROM Route r WHERE r.user.id = :userId)")
    void deleteAllByMember(@Param("userId") Integer userId);
}
