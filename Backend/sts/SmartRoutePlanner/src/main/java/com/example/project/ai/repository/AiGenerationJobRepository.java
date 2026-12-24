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

    @Modifying
    @Query("delete from AiGenerationJob j where j.createdAt < :time")
    int deleteCreatedBefore(@Param("time") Instant time);

    @Modifying
    @Query("delete from AiGenerationJob j where j.userId = :userId")
    void deleteAllByMember(@Param("userId") Integer userId);
}
