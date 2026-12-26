package com.example.project.route.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import com.example.project.member.domain.TravelUser;
import com.example.project.route.dto.RouteListItemDto;
import com.example.project.route.service.RouteCommandService;
import com.example.project.route.service.RouteService;

@ExtendWith(MockitoExtension.class)
class RouteControllerMemberRoutesTest {

    @Mock private RouteService routeService;
    @Mock private RouteCommandService routeCommandService;

    @InjectMocks private RouteController controller;

    @Test
    void 비로그인이면_회원별_일정_목록은_401이다() {
        ResponseEntity<List<RouteListItemDto>> response = controller.getRoutesByMember(1L, null, null);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        verify(routeService, never()).getRoutesByMember(any());
    }

    @Test
    void 다른_회원의_일정_목록은_403이다() {
        TravelUser me = TravelUser.builder().id(1).build();

        ResponseEntity<List<RouteListItemDto>> response = controller.getRoutesByMember(2L, null, me);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        verify(routeService, never()).getRoutesByMember(any());
    }

    @Test
    void 본인의_일정_목록은_200으로_조회된다() {
        TravelUser me = TravelUser.builder().id(1000).build();
        List<RouteListItemDto> routes = List.of();
        when(routeService.getRoutesByMember(1000L)).thenReturn(routes);

        ResponseEntity<List<RouteListItemDto>> response = controller.getRoutesByMember(1000L, null, me);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).isSameAs(routes);
    }
}
