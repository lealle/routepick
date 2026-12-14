package com.example.project.ai;

import java.time.Clock;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

/**
 * AI 일정 생성 전용 스레드 풀.
 * <ul>
 *   <li>크기를 정해 둡니다. 요청이 몰려도 AI 서버로 동시에 나가는 호출은 maxPoolSize개까지입니다.</li>
 *   <li>대기열(queueCapacity)이 차면 거절(AbortPolicy) → 503. 오래 기다리게 하기보다 바로 알려 주는 쪽을 골랐습니다.
 *       CallerRunsPolicy는 웹 요청 스레드가 AI 응답을 기다리게 되어 비동기로 바꾼 의미가 없어집니다.</li>
 * </ul>
 */
@Configuration
@EnableConfigurationProperties(AiGenerationProperties.class)
public class AiGenerationConfig {

    public static final String EXECUTOR = "aiGenerationExecutor";

    @Bean(name = EXECUTOR)
    public ThreadPoolTaskExecutor aiGenerationExecutor(AiGenerationProperties properties) {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(properties.corePoolSize());
        executor.setMaxPoolSize(properties.maxPoolSize());
        executor.setQueueCapacity(properties.queueCapacity());
        executor.setThreadNamePrefix("ai-gen-");
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(30);
        return executor;
    }

    @Bean
    public Clock aiGenerationClock() {
        return Clock.systemUTC();
    }
}
