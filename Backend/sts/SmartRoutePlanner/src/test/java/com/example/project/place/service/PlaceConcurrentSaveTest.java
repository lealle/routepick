package com.example.project.place.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.example.project.place.domain.Place;
import com.example.project.place.dto.PlaceRequestDto;
import com.example.project.place.repository.PlaceRepository;

/**
 * 같은 새 장소를 여러 요청이 동시에 저장하는 상황을 실제 DB(H2, Oracle 호환 모드)로 재현합니다.
 * 서버가 여러 대면 메모리 캐시는 서로 모르므로, 마지막 방어선은 DB 유니크 제약입니다.
 * Google 호출은 목(mock)으로 바꿉니다.
 */
@DataJpaTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:placeuk;MODE=Oracle;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@Import({ PlaceService.class, PlaceResolver.class })
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class PlaceConcurrentSaveTest {

    @Autowired PlaceRepository placeRepository;
    @Autowired PlaceService placeService;
    @Autowired PlaceResolver placeResolver;

    @MockBean GooglePlacesClient googlePlacesClient;

    @BeforeEach
    void clean() {
        placeRepository.deleteAll();
    }

    private static PlaceRequestDto dto(String id) {
        PlaceRequestDto d = new PlaceRequestDto();
        d.setGooglePlaceId(id);
        d.setName(id + "-name");
        d.setLat(37.5);
        d.setLng(127.0);
        d.setTypes(List.of("cafe"));
        return d;
    }

    @Test
    void 같은_googlePlaceId는_두_줄로_저장되지_않는다() {
        placeRepository.saveAndFlush(placeOf("dup"));

        assertThatThrownBy(() -> placeRepository.saveAndFlush(placeOf("dup")))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThat(placeRepository.count()).isEqualTo(1);
    }

    @Test
    void 같은_새_장소를_동시에_저장해도_한_줄만_남고_모두_같은_장소를_받는다() throws Exception {
        // 모든 스레드가 "DB에 없음"을 본 뒤 저장하도록 Google 응답을 조금 늦춥니다.
        when(googlePlacesClient.fetchPlaceDetails("hot")).thenAnswer(inv -> {
            Thread.sleep(200);
            return dto("hot");
        });

        int threads = 8;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1);
        Set<Long> ids = new HashSet<>();
        try {
            List<Future<Place>> results = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                results.add(pool.submit(() -> {
                    start.await();
                    return placeResolver.resolve("hot");
                }));
            }
            start.countDown();
            for (Future<Place> f : results) {
                ids.add(f.get(20, TimeUnit.SECONDS).getId());
            }
        } finally {
            pool.shutdownNow();
        }

        assertThat(placeRepository.count()).isEqualTo(1);
        assertThat(ids).hasSize(1);
    }

    private static Place placeOf(String id) {
        Place p = new Place();
        p.setGooglePlaceId(id);
        p.setName(id);
        p.setLat(1);
        p.setLng(1);
        return p;
    }
}
