package com.example.project.ai.repository;

import java.time.Instant;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.example.project.ai.domain.AiGenerationJob;

public interface AiGenerationJobRepository extends JpaRepository<AiGenerationJob, String> {

    Optional<AiGenerationJob> findByActiveKey(String activeKey);

    Optional<AiGenerationJob> findByIdAndUserId(String id, Integer userId);

    /** 결과에는 저장할 수 없는 Google 장소 내용이 들어 있어, 화면이 받아 갈 시간이 지나면 비운다. */
    @Modifying
    @Query("update AiGenerationJob j set j.resultJson = null where j.resultJson is not null and j.finishedAt < :time")
    int clearResultsFinishedBefore(@Param("time") Instant time);

    @Modifying
    @Query("delete from AiGenerationJob j where j.createdAt < :time")
    int deleteCreatedBefore(@Param("time") Instant time);

    @Modifying
    @Query("delete from AiGenerationJob j where j.userId = :userId")
    void deleteAllByMember(@Param("userId") Integer userId);
}
