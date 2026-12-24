package com.example.project.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.core.task.TaskExecutor;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.example.project.ai.client.AiServerClient;
import com.example.project.ai.domain.AiGenerationJob;
import com.example.project.ai.domain.AiJobStatus;
import com.example.project.ai.dto.AiGenerationRequest;
import com.example.project.ai.exception.AiGenerationBusyException;
import com.example.project.ai.exception.AiJobNotFoundException;
import com.example.project.ai.exception.AiServerException;
import com.example.project.ai.ratelimit.AiRateLimiter;
import com.example.project.ai.repository.AiGenerationJobRepository;
import com.example.project.ai.service.AiGenerationJobService;
import com.example.project.ai.service.AiGenerationJobService.SubmitResult;
import com.example.project.ai.service.AiGenerationRunner;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 작업 등록·중복 방지·상태 변화·시간 초과를 실제 DB(H2, Oracle 호환 모드)로 확인합니다.
 * 스레드 풀 대신 손으로 실행하는 실행기를 넣어, "진행 중" 상태를 원하는 만큼 유지할 수 있게 했습니다.
 */
@DataJpaTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:aijob;MODE=Oracle;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@Import({ AiGenerationJobService.class, AiGenerationRunner.class, AiRateLimiter.class, AiGenerationJobServiceTest.TestBeans.class })
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class AiGenerationJobServiceTest {

    /** 등록된 작업을 쌓아 두었다가 runAll()로 실행합니다. reject=true면 거절합니다. */
    static class ManualExecutor implements TaskExecutor {
        final List<Runnable> queued = new CopyOnWriteArrayList<>();
        volatile boolean reject;

        @Override
        public void execute(Runnable task) {
            if (reject) {
                throw new TaskRejectedException("가득 참");
            }
            queued.add(task);
        }

        void runAll() {
            List<Runnable> tasks = List.copyOf(queued);
            queued.clear();
            tasks.forEach(Runnable::run);
        }
    }

    static class MutableClock extends Clock {
        volatile Instant now = Instant.parse("2026-12-12T00:00:00Z");

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @TestConfiguration
    static class TestBeans {
        @Bean(name = AiGenerationConfig.EXECUTOR)
        ManualExecutor aiGenerationExecutor() {
            return new ManualExecutor();
        }

        @Bean
        MutableClock aiGenerationClock() {
            return new MutableClock();
        }

        /** 횟수 제한은 AiRateLimiterTest·AiGenerationRateLimitTest에서 따로 확인하므로 여기서는 넉넉하게 둡니다. */
        @Bean
        AiGenerationProperties aiGenerationProperties() {
            return new AiGenerationProperties(null, null, null, null, null, null, null, null, null,
                    null, 1000, 1000, null, null);
        }

        @Bean
        ObjectMapper objectMapper() {
            return new ObjectMapper();
        }
    }

    @Autowired AiGenerationJobService service;
    @Autowired AiGenerationJobRepository jobs;
    @Autowired ManualExecutor executor;
    @Autowired MutableClock clock;
    @Autowired ObjectMapper objectMapper;

    @MockBean AiServerClient client;

    private final AiGenerationRequest seoul = new AiGenerationRequest(List.of("서울"), 2, List.of("맛집", "카페"));

    @BeforeEach
    void clean() throws Exception {
        jobs.deleteAll();
        executor.queued.clear();
        executor.reject = false;
        clock.now = Instant.parse("2026-12-12T00:00:00Z");
        when(client.generate(any())).thenReturn(objectMapper.readTree("{\"optimized_places\":[{\"name\":\"경복궁\"}]}"));
    }

    @Test
    @DisplayName("등록하면 바로 PENDING 작업을 돌려주고, 실행되면 DONE과 결과가 저장된다")
    void submitThenComplete() {
        SubmitResult submitted = service.submit(1, seoul);

        assertThat(submitted.deduplicated()).isFalse();
        assertThat(submitted.job().getStatus()).isEqualTo(AiJobStatus.PENDING);
        assertThat(executor.queued).hasSize(1);

        executor.runAll();

        AiGenerationJob done = service.get(1, submitted.job().getId());
        assertThat(done.getStatus()).isEqualTo(AiJobStatus.DONE);
        assertThat(done.getResultJson()).contains("경복궁");
        assertThat(done.getActiveKey()).isNull();
        assertThat(done.getStartedAt()).isNotNull();
        assertThat(done.getFinishedAt()).isNotNull();
    }

    @Test
    @DisplayName("결과를 저장할 때 Google 사진 이름과 작성자는 빼고 나머지는 그대로 둔다")
    void doesNotStorePhotoNames() throws Exception {
        when(client.generate(any())).thenReturn(new ObjectMapper().readTree("""
                {"optimized_places":[[{"id":"p1","name":"경복궁","photoUrl":"","photo_reference":"places/p1/photos/1",
                 "photos":[{"authorAttributions":[{"displayName":"사진가"}]}],"visit_order":1}],[]],"total":1}
                """));
        String id = service.submit(1, seoul).job().getId();

        executor.runAll();

        assertThat(new ObjectMapper().readTree(service.get(1, id).getResultJson())).isEqualTo(new ObjectMapper().readTree("""
                {"optimized_places":[[{"id":"p1","name":"경복궁","photoUrl":"","visit_order":1}],[]],"total":1}
                """));
    }

    @Test
    @DisplayName("진행 중에 같은 조건으로 다시 요청하면 같은 작업을 돌려주고 AI는 한 번만 부른다")
    void deduplicatesWhileActive() {
        SubmitResult first = service.submit(1, seoul);
        // 공백·태그 순서·중복만 다른 같은 조건
        SubmitResult again = service.submit(1,
                new AiGenerationRequest(List.of(" 서울 "), 2, List.of("카페", "맛집", "카페")));

        assertThat(again.deduplicated()).isTrue();
        assertThat(again.job().getId()).isEqualTo(first.job().getId());
        assertThat(jobs.count()).isEqualTo(1);

        executor.runAll();
        verify(client, times(1)).generate(any());
    }

    @Test
    @DisplayName("다른 사용자이거나 조건이 다르면 새 작업이다")
    void differentUserOrRequestCreatesNewJob() {
        String a = service.submit(1, seoul).job().getId();
        String b = service.submit(2, seoul).job().getId();
        String c = service.submit(1, new AiGenerationRequest(List.of("서울"), 3, List.of("맛집", "카페"))).job().getId();

        assertThat(Set.of(a, b, c)).hasSize(3);
    }

    @Test
    @DisplayName("끝난 뒤 같은 조건으로 다시 요청하면 새로 만든다(결과를 재사용하지 않음)")
    void newJobAfterFinished() {
        String first = service.submit(1, seoul).job().getId();
        executor.runAll();

        SubmitResult again = service.submit(1, seoul);

        assertThat(again.deduplicated()).isFalse();
        assertThat(again.job().getId()).isNotEqualTo(first);
    }

    @Test
    @DisplayName("같은 조건 요청 10개가 동시에 들어와도 작업은 하나만 생긴다")
    void concurrentSubmitsCreateOneJob() throws Exception {
        int threads = 10;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch go = new CountDownLatch(1);
        Set<String> ids = ConcurrentHashMap.newKeySet();
        List<Throwable> errors = new CopyOnWriteArrayList<>();
        try {
            for (int i = 0; i < threads; i++) {
                pool.submit(() -> {
                    ready.countDown();
                    try {
                        go.await();
                        ids.add(service.submit(1, seoul).job().getId());
                    } catch (Throwable t) {
                        errors.add(t);
                    }
                });
            }
            ready.await(5, TimeUnit.SECONDS);
            go.countDown();
        } finally {
            pool.shutdown();
            assertThat(pool.awaitTermination(20, TimeUnit.SECONDS)).isTrue();
        }

        assertThat(errors).isEmpty();
        assertThat(ids).hasSize(1);
        assertThat(jobs.count()).isEqualTo(1);
        assertThat(executor.queued).hasSize(1);
    }

    @Test
    @DisplayName("AI 서버가 실패하면 FAILED가 되고 짧은 문구만 남으며, 다시 요청할 수 있다")
    void aiFailure() {
        when(client.generate(any())).thenThrow(
                new AiServerException("AI_SERVER_ERROR", "AI 서버가 일정을 만들지 못했습니다.", null));
        String id = service.submit(1, seoul).job().getId();

        executor.runAll();

        AiGenerationJob failed = service.get(1, id);
        assertThat(failed.getStatus()).isEqualTo(AiJobStatus.FAILED);
        assertThat(failed.getErrorCode()).isEqualTo("AI_SERVER_ERROR");
        assertThat(failed.getActiveKey()).isNull();
        assertThat(service.submit(1, seoul).job().getId()).isNotEqualTo(id);
    }

    @Test
    @DisplayName("대기열이 가득 차면 503용 예외를 던지고, 작업은 BUSY로 끝나 다시 요청할 수 있다")
    void rejectedWhenQueueFull() {
        executor.reject = true;

        assertThatThrownBy(() -> service.submit(1, seoul)).isInstanceOf(AiGenerationBusyException.class);

        AiGenerationJob job = jobs.findAll().get(0);
        assertThat(job.getStatus()).isEqualTo(AiJobStatus.FAILED);
        assertThat(job.getErrorCode()).isEqualTo("BUSY");
        assertThat(job.getActiveKey()).isNull();

        executor.reject = false;
        assertThat(service.submit(1, seoul).deduplicated()).isFalse();
    }

    @Test
    @DisplayName("5분이 지나도 안 끝난 작업은 조회할 때 TIMEOUT으로 끝나고, 늦게 온 결과는 버린다")
    void staleJobTimesOut() {
        String id = service.submit(1, seoul).job().getId();
        clock.now = clock.now.plus(Duration.ofMinutes(6));

        AiGenerationJob expired = service.get(1, id);
        assertThat(expired.getStatus()).isEqualTo(AiJobStatus.FAILED);
        assertThat(expired.getErrorCode()).isEqualTo("TIMEOUT");

        executor.runAll(); // 서버가 재시작 없이 늦게 처리한 경우
        assertThat(service.get(1, id).getStatus()).isEqualTo(AiJobStatus.FAILED);
        verify(client, times(0)).generate(any());
    }

    @Test
    @DisplayName("오래 기다린 작업도 시작하면 그때부터 5분을 잰다")
    void waitingTimeIsNotCountedAsRunningTime() {
        String id = service.submit(1, seoul).job().getId();
        clock.now = clock.now.plus(Duration.ofMinutes(4));
        AiGenerationJob job = jobs.findById(id).orElseThrow();
        job.markRunning(clock.instant());
        jobs.saveAndFlush(job);

        clock.now = clock.now.plus(Duration.ofMinutes(4));
        assertThat(service.get(1, id).getStatus()).isEqualTo(AiJobStatus.RUNNING);

        clock.now = clock.now.plus(Duration.ofMinutes(2));
        assertThat(service.get(1, id).getErrorCode()).isEqualTo("TIMEOUT");
    }

    @Test
    @DisplayName("아무도 조회하지 않아도, 5분 넘게 기다린 작업은 AI를 부르지 않고 TIMEOUT으로 끝난다")
    void expiredWaitDoesNotCallAi() {
        String id = service.submit(1, seoul).job().getId();
        clock.now = clock.now.plus(Duration.ofMinutes(6));

        executor.runAll();

        verify(client, times(0)).generate(any());
        assertThat(jobs.findById(id).orElseThrow().getErrorCode()).isEqualTo("TIMEOUT");
    }

    @Test
    @DisplayName("멈춘 작업이 있어도 같은 조건으로 새로 요청할 수 있다")
    void staleJobDoesNotBlockResubmit() {
        String stuck = service.submit(1, seoul).job().getId();
        clock.now = clock.now.plus(Duration.ofMinutes(6));

        SubmitResult again = service.submit(1, seoul);

        assertThat(again.deduplicated()).isFalse();
        assertThat(again.job().getId()).isNotEqualTo(stuck);
        assertThat(jobs.findById(stuck).orElseThrow().getErrorCode()).isEqualTo("TIMEOUT");
    }

    @Test
    @DisplayName("다른 사람의 작업은 볼 수 없다(없는 작업과 같은 404)")
    void otherUsersJobIsHidden() {
        String id = service.submit(1, seoul).job().getId();

        assertThatThrownBy(() -> service.get(2, id)).isInstanceOf(AiJobNotFoundException.class);
        assertThatThrownBy(() -> service.get(1, "no-such-id")).isInstanceOf(AiJobNotFoundException.class);
    }
}
