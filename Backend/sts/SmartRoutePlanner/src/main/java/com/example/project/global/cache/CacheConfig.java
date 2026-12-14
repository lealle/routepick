package com.example.project.global.cache;

import java.util.List;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.cache.caffeine.CaffeineCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.Ticker;

/**
 * 서버 메모리 캐시(Caffeine) 설정.
 * <ul>
 *   <li>캐시마다 TTL·최대 개수를 따로 둡니다 (Spring 기본 spec 문자열 하나로는 캐시별로 못 나눔).</li>
 *   <li>등록하지 않은 이름의 캐시는 만들지 않습니다. {@code @Cacheable("오타")}가 조용히 새 캐시를 만들지 않게.</li>
 *   <li>null 값은 저장하지 않습니다. Google 응답이 비면 예외로 끝나고, 예외는 캐시되지 않습니다.</li>
 *   <li>적중률을 볼 수 있게 recordStats()를 켭니다. Actuator를 붙이면 cache.gets{result=hit|miss} 로 나옵니다.</li>
 * </ul>
 * 서버를 여러 대 띄우면 캐시는 서버마다 따로입니다. 장소 상세는 서버별로 한 번씩 더 불러도 괜찮은 데이터라
 * Redis 같은 공유 캐시는 두지 않았습니다(외부 서비스·비용 없이 시작).
 */
@Configuration
@EnableCaching
@EnableConfigurationProperties(PlaceCacheProperties.class)
public class CacheConfig {

    @Bean
    public CacheManager cacheManager(PlaceCacheProperties placeProps, ObjectProvider<Ticker> ticker) {
        CaffeineCacheManager manager = new CaffeineCacheManager();
        manager.setAllowNullValues(false);
        // 빈 목록을 주면 "정해진 캐시만 쓰는" 모드가 됩니다. 아래에서 캐시를 하나씩 등록합니다.
        manager.setCacheNames(List.of());
        manager.registerCustomCache(CacheNames.PLACE_DETAILS,
                placeDetailsCache(placeProps, ticker.getIfAvailable(Ticker::systemTicker)));
        return manager;
    }

    static Cache<Object, Object> placeDetailsCache(PlaceCacheProperties props, Ticker ticker) {
        return Caffeine.newBuilder()
                .expireAfterWrite(props.ttl())
                .maximumSize(props.maximumSize())
                .ticker(ticker)
                .recordStats()
                .build();
    }
}
