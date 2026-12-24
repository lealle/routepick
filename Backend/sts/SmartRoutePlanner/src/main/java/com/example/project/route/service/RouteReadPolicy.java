package com.example.project.route.service;

import java.util.Objects;

import com.example.project.route.domain.Route;
import com.example.project.route.exception.RouteAccessDeniedException;
import com.example.project.route.exception.RouteAccessDeniedException.Reason;

/**
 * 일정을 읽을 수 있는 사람을 정하는 규칙. 공개 일정은 누구나, 비공개 일정은 작성자만 읽습니다.
 * 작성자가 탈퇴하면 공개 일정도 복구할 때까지 비공개로 봅니다.
 * 상세 조회뿐 아니라 일정에 딸린 리뷰와 좋아요도 이 규칙을 씁니다.
 */
public final class RouteReadPolicy {

    private RouteReadPolicy() {
    }

    /** @param viewerId 로그인 사용자 ID, 비로그인이면 null */
    public static boolean canRead(Route route, Integer viewerId) {
        return isOwner(route, viewerId)
                || route.isPublic() && (route.getUser() == null || route.getUser().isEnabled());
    }

    /** 읽을 수 없으면 {@link RouteAccessDeniedException} 을 던집니다. */
    public static void checkReadable(Route route, Integer viewerId) {
        if (!canRead(route, viewerId)) {
            throw new RouteAccessDeniedException(viewerId == null ? Reason.LOGIN_REQUIRED : Reason.NOT_OWNER);
        }
    }

    /** 작성자 ID 는 지연 로딩 프록시에서도 추가 조회 없이 읽힙니다. */
    static boolean isOwner(Route route, Integer userId) {
        Integer ownerId = route.getUser() != null ? route.getUser().getId() : null;
        return ownerId != null && Objects.equals(ownerId, userId);
    }
}
