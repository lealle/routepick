package com.example.project.route.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.transaction.annotation.EnableTransactionManagement;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.MemberLikeRouteRepository;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.place.domain.Place;
import com.example.project.place.service.PlaceResolver;
import com.example.project.review.repository.ReviewRepository;
import com.example.project.route.domain.Route;
import com.example.project.route.dto.RouteCreateRequestDto;
import com.example.project.route.repository.RoutePlaceRepository;
import com.example.project.route.repository.RouteRepository;

/**
 * 실제 Spring 트랜잭션 프록시를 띄워서 "외부 API 호출 때는 트랜잭션이 없고,
 * DB 저장 때만 쓰기 트랜잭션이 있다"는 것을 확인합니다. DB 없이 기록용 트랜잭션 매니저를 씁니다.
 */
class RouteCommandServiceTransactionTest {

    /** 트랜잭션 시작·커밋만 세는 가짜 매니저 */
    static class RecordingTxManager extends AbstractPlatformTransactionManager {
        final List<String> events = new ArrayList<>();
        @Override protected Object doGetTransaction() { return new Object(); }
        @Override protected void doBegin(Object tx, org.springframework.transaction.TransactionDefinition def) {
            events.add(def.isReadOnly() ? "begin-readonly" : "begin-write");
        }
        @Override protected void doCommit(DefaultTransactionStatus status) { events.add("commit"); }
        @Override protected void doRollback(DefaultTransactionStatus status) { events.add("rollback"); }
    }

    @Configuration
    @EnableTransactionManagement
    static class Config {
        @Bean RecordingTxManager transactionManager() { return new RecordingTxManager(); }
        @Bean RouteRepository routeRepository() { return mock(RouteRepository.class); }
        @Bean RoutePlaceRepository routePlaceRepository() { return mock(RoutePlaceRepository.class); }
        @Bean TravelUserRepository travelUserRepository() { return mock(TravelUserRepository.class); }
        @Bean PlaceResolver placeResolver() { return mock(PlaceResolver.class); }
        @Bean RouteService routeService(RouteRepository r, RoutePlaceRepository rp, TravelUserRepository u) {
            return new RouteService(r, rp, u, mock(ReviewRepository.class), mock(MemberLikeRouteRepository.class));
        }
        @Bean RouteCommandService routeCommandService(RouteService s, PlaceResolver p) {
            return new RouteCommandService(s, p);
        }
    }

    private final ApplicationContextRunner runner = new ApplicationContextRunner().withUserConfiguration(Config.class);

    private static RouteCreateRequestDto requestWith(String... placeIds) {
        RouteCreateRequestDto dto = new RouteCreateRequestDto();
        dto.setTitle("서울 여행");
        List<RouteCreateRequestDto.SimplePlaceDto> day = new ArrayList<>();
        for (String id : placeIds) {
            RouteCreateRequestDto.SimplePlaceDto sp = new RouteCreateRequestDto.SimplePlaceDto();
            sp.setPlaceId(id);
            day.add(sp);
        }
        dto.setPlaces(List.of(day));
        return dto;
    }

    private static Place place(String id) {
        Place p = new Place();
        p.setGooglePlaceId(id);
        p.setName(id);
        return p;
    }

    @Test
    void 장소_조회는_트랜잭션_밖에서_하고_저장만_쓰기_트랜잭션에서_한다() {
        runner.run(ctx -> {
            RecordingTxManager tx = ctx.getBean(RecordingTxManager.class);
            PlaceResolver resolver = ctx.getBean(PlaceResolver.class);
            RouteRepository routeRepository = ctx.getBean(RouteRepository.class);
            TravelUserRepository users = ctx.getBean(TravelUserRepository.class);

            List<Boolean> txActiveDuringResolve = new ArrayList<>();
            when(resolver.resolveAll(anyCollection())).thenAnswer(inv -> {
                txActiveDuringResolve.add(TransactionSynchronizationManager.isActualTransactionActive());
                return Map.of("a", place("a"), "b", place("b"));
            });
            when(users.findById(7)).thenReturn(Optional.of(TravelUser.builder().id(7).build()));
            List<Boolean> txActiveDuringSave = new ArrayList<>();
            when(routeRepository.save(any(Route.class))).thenAnswer(inv -> {
                txActiveDuringSave.add(TransactionSynchronizationManager.isActualTransactionActive()
                        && !TransactionSynchronizationManager.isCurrentTransactionReadOnly());
                Route r = inv.getArgument(0);
                r.setId(100L);
                return r;
            });

            Long id = ctx.getBean(RouteCommandService.class).createRoute(requestWith("a", "b"), 7);

            assertThat(id).isEqualTo(100L);
            assertThat(txActiveDuringResolve).containsExactly(false);
            assertThat(txActiveDuringSave).containsExactly(true);
            assertThat(tx.events).containsExactly("begin-write", "commit");
        });
    }

    @Test
    void 작성자가_아니면_Google을_부르기_전에_거절한다() {
        runner.run(ctx -> {
            RouteRepository routeRepository = ctx.getBean(RouteRepository.class);
            PlaceResolver resolver = ctx.getBean(PlaceResolver.class);
            Route route = new Route();
            route.setUser(TravelUser.builder().id(1).build());
            when(routeRepository.findById(10L)).thenReturn(Optional.of(route));

            assertThatThrownBy(() -> ctx.getBean(RouteCommandService.class).updateRoute(10L, requestWith("a"), 2))
                    .isInstanceOf(AccessDeniedException.class);
            verify(resolver, never()).resolveAll(anyCollection());
        });
    }

    @Test
    void 미리_조회되지_않은_장소가_있으면_저장하지_않고_롤백한다() {
        runner.run(ctx -> {
            RecordingTxManager tx = ctx.getBean(RecordingTxManager.class);
            when(ctx.getBean(PlaceResolver.class).resolveAll(anyCollection())).thenReturn(Map.of());
            when(ctx.getBean(TravelUserRepository.class).findById(7))
                    .thenReturn(Optional.of(TravelUser.builder().id(7).build()));
            when(ctx.getBean(RouteRepository.class).save(any(Route.class))).thenAnswer(inv -> inv.getArgument(0));

            assertThatThrownBy(() -> ctx.getBean(RouteCommandService.class).createRoute(requestWith("a"), 7))
                    .isInstanceOf(IllegalStateException.class);
            assertThat(tx.events).containsExactly("begin-write", "rollback");
        });
    }
}
