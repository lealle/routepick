package com.example.project.member.controller;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.access.AccessDeniedException;

import com.example.project.member.domain.TravelUser;
import com.example.project.member.service.MemberLikeRouteService;

@ExtendWith(MockitoExtension.class)
class MemberLikeRouteControllerTest {

    @Mock private MemberLikeRouteService likeService;

    @InjectMocks private MemberLikeRouteController controller;

    @Test
    void 다른_사람_이름으로_좋아요를_누를_수_없다() {
        TravelUser me = TravelUser.builder().id(1).build();

        assertThatThrownBy(() -> controller.like(2, 10L, me))
                .isInstanceOf(AccessDeniedException.class);
        verify(likeService, never()).like(anyInt(), any());
    }

    @Test
    void 본인_좋아요는_처리된다() {
        TravelUser me = TravelUser.builder().id(1000).build();

        controller.like(Integer.valueOf(1000), 10L, me);

        verify(likeService).like(1000, 10L);
    }

    @Test
    void 다른_사람의_좋아요_목록은_볼_수_없다() {
        TravelUser me = TravelUser.builder().id(1).build();

        assertThatThrownBy(() -> controller.getLikedRoutes(2, me))
                .isInstanceOf(AccessDeniedException.class);
    }
}
