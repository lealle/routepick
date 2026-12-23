package com.example.project.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

class AiGenerationConfigTest {

    @Test
    @DisplayName("기본값: 연결 2초, 응답 90초, 5분 뒤 시간 초과, 동시 4개, 대기 20개")
    void defaults() {
        AiGenerationProperties p = AiGenerationProperties.defaults();
        assertThat(p.connectTimeout()).isEqualTo(Duration.ofSeconds(2));
        assertThat(p.readTimeout()).isEqualTo(Duration.ofSeconds(90));
        assertThat(p.staleAfter()).isEqualTo(Duration.ofMinutes(5));
        assertThat(p.staleAfter()).isGreaterThan(p.readTimeout());
        assertThat(p.corePoolSize()).isEqualTo(4);
        assertThat(p.maxPoolSize()).isEqualTo(4);
        assertThat(p.queueCapacity()).isEqualTo(20);
    }

    @Test
    @DisplayName("기본 설정에서 요청 4건은 대기열에서 기다리지 않고 바로 시작한다")
    void runsUpToMaxWithoutWaiting() throws InterruptedException {
        ThreadPoolTaskExecutor executor = new AiGenerationConfig().aiGenerationExecutor(AiGenerationProperties.defaults());
        executor.initialize();
        CountDownLatch started = new CountDownLatch(4);
        CountDownLatch release = new CountDownLatch(1);
        try {
            for (int i = 0; i < 4; i++) {
                executor.execute(() -> {
                    started.countDown();
                    try {
                        release.await(5, TimeUnit.SECONDS);
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                });
            }
            assertThat(started.await(2, TimeUnit.SECONDS)).isTrue();
        } finally {
            release.countDown();
            executor.shutdown();
        }
    }

    @Test
    @DisplayName("스레드와 대기열이 모두 차면 기다리지 않고 거절한다(→ 503)")
    void rejectsWhenFull() throws InterruptedException {
        AiGenerationProperties small = new AiGenerationProperties(null, null, null, null, null, null, 1, 1, 1,
                null, null, null, null, null);
        ThreadPoolTaskExecutor executor = new AiGenerationConfig().aiGenerationExecutor(small);
        executor.initialize();
        CountDownLatch release = new CountDownLatch(1);
        try {
            Runnable blocking = () -> {
                try {
                    release.await(5, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            };
            executor.execute(blocking); // 실행 중
            executor.execute(blocking); // 대기열

            assertThatThrownBy(() -> executor.execute(blocking)).isInstanceOf(TaskRejectedException.class);
            assertThat(Thread.currentThread().getName()).doesNotStartWith("ai-gen-");
        } finally {
            release.countDown();
            executor.shutdown();
        }
    }
}
