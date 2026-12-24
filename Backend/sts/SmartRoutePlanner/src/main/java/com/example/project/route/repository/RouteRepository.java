package com.example.project.route.repository;

import com.example.project.route.domain.Route;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

/**
 * Route 엔티티용 JPA Repository
 */
public interface RouteRepository extends JpaRepository<Route, Long> {

    /**
     * 특정 회원이 만든 일정 목록 조회
     * TravelUser의 PK는 Integer라서 Integer 타입을 사용한다.
     */
    List<Route> findAllByUser_Id(Integer memberId);

    /** 같은 저장 요청으로 이미 만든 일정 */
    Optional<Route> findBySaveKey(String saveKey);

    /** 일정 작성자의 번호 */
    @Query("SELECT r.user.id FROM Route r WHERE r.id = :id")
    Optional<Integer> findOwnerId(@Param("id") Long id);

    /** 수정할 일정. 같은 일정을 고치는 다른 요청은 이 트랜잭션이 끝날 때까지 기다립니다. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT r FROM Route r WHERE r.id = :id")
    Optional<Route> findByIdForUpdate(@Param("id") Long id);

    @Modifying
    @Query("DELETE FROM Route r WHERE r.user.id = :userId")
    void deleteAllByMember(@Param("userId") Integer userId);
}
