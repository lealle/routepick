package com.example.project.route.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import com.example.project.member.domain.TravelUser;
import com.example.project.route.dto.RouteDetailResponseDto;
import com.example.project.route.dto.RouteVisibilityRequest;
import com.example.project.route.dto.RouteVisibilityResponse;
import com.example.project.route.exception.RouteAccessDeniedException;
import com.example.project.route.service.RouteCommandService;
import com.example.project.route.service.RouteService;

/**
 * PR #15 과 같은 방식: 컨트롤러가 401/403 을 ResponseEntity 로 직접 돌려줍니다.
 * (GlobalExceptionHandler 가 RuntimeException 을 400 으로 바꾸기 때문)
 */
@ExtendWith(MockitoExtension.class)
class RouteControllerVisibilityTest {

    @Mock private RouteService routeService;
    @Mock private RouteCommandService routeCommandService;

    @InjectMocks private RouteController controller;

    private static RouteVisibilityRequest makePublic() {
        RouteVisibilityRequest body = new RouteVisibilityRequest();
        body.setIsPublic(true);
        return body;
    }

    @Test
    void 비로그인이면_공개_전환은_401이고_서비스를_부르지_않는다() {
        ResponseEntity<RouteVisibilityResponse> response = controller.changeVisibility(10L, makePublic(), null);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        verify(routeService, never()).changeVisibility(anyLong(), anyInt(), anyBoolean());
    }

    @Test
    void 남의_일정_공개_전환은_403이다() {
        TravelUser other = TravelUser.builder().id(2).build();
        when(routeService.changeVisibility(10L, 2, true))
                .thenThrow(new RouteAccessDeniedException(RouteAccessDeniedException.Reason.NOT_OWNER));

        ResponseEntity<RouteVisibilityResponse> response = controller.changeVisibility(10L, makePublic(), other);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void 본인_일정_공개_전환은_200이고_바뀐_값을_돌려준다() {
        TravelUser me = TravelUser.builder().id(1000).build();
        when(routeService.changeVisibility(10L, 1000, true)).thenReturn(true);

        ResponseEntity<RouteVisibilityResponse> response = controller.changeVisibility(10L, makePublic(), me);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody().getIsPublic()).isTrue();
    }

    @Test
    void 공개_여부_값이_없으면_400이고_서비스를_부르지_않는다() {
        TravelUser me = TravelUser.builder().id(1000).build();

        ResponseEntity<RouteVisibilityResponse> response =
                controller.changeVisibility(10L, new RouteVisibilityRequest(), me);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        verify(routeService, never()).changeVisibility(anyLong(), anyInt(), anyBoolean());
    }

    @Test
    void 비공개_상세를_비로그인이_열면_401이다() {
        when(routeService.getRouteDetail(10L, null))
                .thenThrow(new RouteAccessDeniedException(RouteAccessDeniedException.Reason.LOGIN_REQUIRED));

        ResponseEntity<RouteDetailResponseDto> response = controller.getRouteDetail(10L, null);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void 비공개_상세를_타인이_열면_403이다() {
        TravelUser other = TravelUser.builder().id(2).build();
        when(routeService.getRouteDetail(10L, 2))
                .thenThrow(new RouteAccessDeniedException(RouteAccessDeniedException.Reason.NOT_OWNER));

        ResponseEntity<RouteDetailResponseDto> response = controller.getRouteDetail(10L, other);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }
}
