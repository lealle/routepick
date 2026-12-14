package com.example.project.global.config;

import org.springframework.boot.autoconfigure.orm.jpa.HibernatePropertiesCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * JPA 성능 기본값. 설정 파일이 저장소에 없어서 코드로 둡니다.
 * <p>
 * {@code hibernate.default_batch_fetch_size}: 지연 로딩되는 연관 엔티티·컬렉션(예: 장소의 사진 목록)을
 * 하나씩 조회하지 않고 IN 절로 최대 100개씩 묶어 조회합니다. 개별 쿼리를 고치지 못한 곳의 N+1을 줄이는 안전망입니다.
 * <p>
 * application.properties에 같은 키({@code spring.jpa.properties.hibernate.default_batch_fetch_size})가 있으면
 * 그 값을 그대로 씁니다 (putIfAbsent).
 */
@Configuration
public class JpaPerformanceConfig {

    static final String BATCH_FETCH_SIZE = "hibernate.default_batch_fetch_size";
    static final int DEFAULT_BATCH_FETCH_SIZE = 100;

    @Bean
    public HibernatePropertiesCustomizer jpaPerformanceDefaults() {
        return props -> props.putIfAbsent(BATCH_FETCH_SIZE, DEFAULT_BATCH_FETCH_SIZE);
    }
}
