package com.example.project.ai.repository;

import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

import com.example.project.ai.domain.AiGenerationJob;

public interface AiGenerationJobRepository extends JpaRepository<AiGenerationJob, String> {

    Optional<AiGenerationJob> findByActiveKey(String activeKey);

    Optional<AiGenerationJob> findByIdAndUserId(String id, Integer userId);
}
