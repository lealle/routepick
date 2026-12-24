package com.example.project.global.cleanup;

import java.time.Duration;
import java.time.Instant;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.example.project.ai.repository.AiGenerationJobRepository;
import com.example.project.member.service.WithdrawnAccountRemover;
import com.example.project.security.token.TokenRepository;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

/**
 * 다시 쓰이지 않는 로그인 기록과 AI 작업은 하루에 한 번, 복구 기한이 지난 탈퇴 회원은 한 시간에 한 번 지웁니다.
 * 개발 PC처럼 자주 껐다 켜는 곳에서도 돌도록, 정해진 시각이 아니라 서버를 켠 뒤 10분부터 일정한 간격으로 실행합니다.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class ExpiredDataCleanup {

    /** 끝난 작업은 문제를 살펴볼 수 있게 일주일 동안 둡니다. 결과는 먼저 비웁니다. */
    static final Duration KEEP_JOBS = Duration.ofDays(7);

    /** 화면은 작업이 끝나면 몇 초 안에 결과를 받아 갑니다. 응답을 놓치고 다시 물을 때를 위해 잠깐만 둡니다. */
    static final Duration KEEP_RESULTS = Duration.ofMinutes(10);

    private final TokenRepository tokens;
    private final AiGenerationJobRepository jobs;
    private final WithdrawnAccountRemover withdrawn;

    @Scheduled(initialDelayString = "PT10M", fixedDelayString = "P1D")
    @Transactional
    public void run() {
        Instant now = Instant.now();
        int removedTokens = tokens.deleteFinished(now);
        int removedJobs = jobs.deleteCreatedBefore(now.minus(KEEP_JOBS));
        log.info("끝난 기록 정리: 로그인 {}건, AI 작업 {}건", removedTokens, removedJobs);
    }

    @Scheduled(initialDelayString = "PT10M", fixedDelayString = "PT10M")
    @Transactional
    public void clearResults() {
        jobs.clearResultsFinishedBefore(Instant.now().minus(KEEP_RESULTS));
    }

    @Scheduled(initialDelayString = "PT10M", fixedDelayString = "PT1H")
    public void removeWithdrawn() {
        withdrawn.removeExpired();
    }

    @Configuration
    @EnableScheduling
    static class Scheduling {
    }
}
