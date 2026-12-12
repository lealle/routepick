package com.example.project.ai.controller;

import java.net.URI;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.example.project.ai.AiGenerationProperties;
import com.example.project.ai.domain.AiGenerationJob;
import com.example.project.ai.domain.AiJobStatus;
import com.example.project.ai.dto.AiGenerationRequest;
import com.example.project.ai.dto.AiJobResponse;
import com.example.project.ai.service.AiGenerationJobService;
import com.example.project.ai.service.AiGenerationJobService.SubmitResult;
import com.example.project.member.domain.TravelUser;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;

/**
 * AI 일정 생성 (비동기 작업 + 폴링)
 * <ul>
 *   <li>POST /api/ai/generations : 작업 등록 → 202 + Location. 같은 조건으로 진행 중이면 그 작업을 돌려줌</li>
 *   <li>GET /api/ai/generations/{jobId} : 상태 조회. DONE이면 result에 FastAPI /generate 응답이 그대로 들어감</li>
 * </ul>
 * 로그인한 사용자만 쓸 수 있고(보안 설정의 anyRequest().authenticated()), 자기 작업만 볼 수 있습니다.
 */
@RestController
@RequiredArgsConstructor
@RequestMapping("/api/ai/generations")
public class AiGenerationController {

    private final AiGenerationJobService service;
    private final ObjectMapper objectMapper;
    private final AiGenerationProperties properties;

    @PostMapping
    public ResponseEntity<AiJobResponse> submit(@AuthenticationPrincipal TravelUser user,
            @Valid @RequestBody AiGenerationRequest request) {
        SubmitResult submitted = service.submit(user.getId(), request);
        AiJobResponse body = toResponse(submitted.job(), submitted.deduplicated());
        return ResponseEntity.accepted()
                .location(URI.create("/api/ai/generations/" + submitted.job().getId()))
                .body(body);
    }

    @GetMapping("/{jobId}")
    public AiJobResponse get(@AuthenticationPrincipal TravelUser user, @PathVariable("jobId") String jobId) {
        return toResponse(service.get(user.getId(), jobId), null);
    }

    private AiJobResponse toResponse(AiGenerationJob job, Boolean deduplicated) {
        JsonNode result = null;
        if (job.getStatus() == AiJobStatus.DONE && job.getResultJson() != null) {
            try {
                result = objectMapper.readTree(job.getResultJson());
            } catch (JsonProcessingException e) {
                throw new IllegalStateException("저장된 결과를 읽을 수 없습니다.", e);
            }
        }
        return AiJobResponse.of(job, result, deduplicated, properties.pollAfterMs());
    }
}
