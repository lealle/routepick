package com.example.project.route.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.route.domain.Route;
import com.example.project.route.dto.RouteDetailResponseDto;
import com.example.project.route.exception.RouteAccessDeniedException;
import com.example.project.route.exception.RouteAccessDeniedException.Reason;
import com.example.project.route.repository.RoutePlaceRepository;
import com.example.project.route.repository.RouteRepository;

@ExtendWith(MockitoExtension.class)
class RouteServiceVisibilityTest {

    @Mock private RouteRepository routeRepository;
    @Mock private RoutePlaceRepository routePlaceRepository;
    @Mock private TravelUserRepository travelUserRepository;

    @InjectMocks private RouteService routeService;

    private Route route(int ownerId, boolean isPublic) {
        Route route = new Route();
        route.setId(10L);
        route.setUser(TravelUser.builder().id(ownerId).build());
        route.setPublic(isPublic);
        when(routeRepository.findById(10L)).thenReturn(Optional.of(route));
        return route;
    }

    @Test
    void 새_일정_엔티티는_기본_비공개다() {
        assertThat(new Route().isPublic()).isFalse();
    }

    @Test
    void 공개_일정은_비로그인도_상세를_본다() {
        route(1000, true);
        when(routePlaceRepository.findByRouteIdOrderByDayIndexAscOrderIndexAsc(10L)).thenReturn(List.of());

        RouteDetailResponseDto dto = routeService.getRouteDetail(10L, null);

        assertThat(dto.getIsPublic()).isTrue();
    }

    @Test
    void 비공개_일정을_비로그인이_보면_로그인_필요() {
        route(1000, false);

        assertThatThrownBy(() -> routeService.getRouteDetail(10L, null))
                .isInstanceOfSatisfying(RouteAccessDeniedException.class,
                        e -> assertThat(e.getReason()).isEqualTo(Reason.LOGIN_REQUIRED));
        verify(routePlaceRepository, never()).findByRouteIdOrderByDayIndexAscOrderIndexAsc(any());
    }

    @Test
    void 비공개_일정을_타인이_보면_본인_아님() {
        route(1000, false);

        assertThatThrownBy(() -> routeService.getRouteDetail(10L, 2))
                .isInstanceOfSatisfying(RouteAccessDeniedException.class,
                        e -> assertThat(e.getReason()).isEqualTo(Reason.NOT_OWNER));
        verify(routePlaceRepository, never()).findByRouteIdOrderByDayIndexAscOrderIndexAsc(any());
    }

    @Test
    void 비공개_일정을_본인은_본다() {
        route(1000, false);
        when(routePlaceRepository.findByRouteIdOrderByDayIndexAscOrderIndexAsc(10L)).thenReturn(List.of());

        RouteDetailResponseDto dto = routeService.getRouteDetail(10L, 1000);

        assertThat(dto.getIsPublic()).isFalse();
    }

    @Test
    void 본인은_공개로_바꿀_수_있다() {
        Route route = route(1000, false);

        boolean result = routeService.changeVisibility(10L, 1000, true);

        assertThat(result).isTrue();
        assertThat(route.isPublic()).isTrue();
    }

    @Test
    void 남의_일정은_공개로_바꿀_수_없다() {
        Route route = route(1000, false);

        assertThatThrownBy(() -> routeService.changeVisibility(10L, 2, true))
                .isInstanceOfSatisfying(RouteAccessDeniedException.class,
                        e -> assertThat(e.getReason()).isEqualTo(Reason.NOT_OWNER));
        assertThat(route.isPublic()).isFalse();
    }
}
