package com.example.project.route.service;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;

import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.MemberLikeRouteRepository;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.review.repository.ReviewRepository;
import com.example.project.route.domain.Route;
import com.example.project.route.dto.RouteCreateRequestDto;
import com.example.project.route.repository.RoutePlaceRepository;
import com.example.project.route.repository.RouteRepository;

@ExtendWith(MockitoExtension.class)
class RouteServiceOwnerTest {

    @Mock private RouteRepository routeRepository;
    @Mock private RoutePlaceRepository routePlaceRepository;
    @Mock private TravelUserRepository travelUserRepository;
    @Mock private ReviewRepository reviewRepository;
    @Mock private MemberLikeRouteRepository likeRepository;

    @InjectMocks private RouteService routeService;

    private Route routeOwnedBy(int ownerId) {
        Route route = new Route();
        route.setUser(TravelUser.builder().id(ownerId).build());
        return route;
    }

    @Test
    void 남의_일정은_삭제할_수_없다() {
        when(routeRepository.findById(10L)).thenReturn(Optional.of(routeOwnedBy(1)));

        assertThatThrownBy(() -> routeService.deleteRoute(10L, 2))
                .isInstanceOf(AccessDeniedException.class);
        verify(routeRepository, never()).deleteById(any());
        verify(routePlaceRepository, never()).deleteByRouteId(any());
        verifyNoInteractions(reviewRepository, likeRepository);
    }

    @Test
    void 본인_일정은_삭제된다() {
        when(routeRepository.findById(10L)).thenReturn(Optional.of(routeOwnedBy(1000)));

        routeService.deleteRoute(10L, Integer.valueOf(1000));

        verify(routePlaceRepository).deleteByRouteId(10L);
        verify(routeRepository).deleteById(10L);
    }

    @Test
    void 남의_일정은_수정할_수_없다() {
        when(routeRepository.findByIdForUpdate(10L)).thenReturn(Optional.of(routeOwnedBy(1)));
        RouteCreateRequestDto dto = new RouteCreateRequestDto();
        dto.setPlaces(List.of());

        assertThatThrownBy(() -> routeService.updateRoute(10L, dto, 2, Map.of()))
                .isInstanceOf(AccessDeniedException.class);
        verify(routePlaceRepository, never()).deleteByRouteId(any());
    }
}
