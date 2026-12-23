package com.example.project.member.controller;

import java.util.Objects;

import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import com.example.project.member.domain.TravelUser;
import com.example.project.member.service.MemberLikeRouteService;
import com.example.project.route.exception.RouteAccessDeniedException;

import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/v1/users/{userId}")
@RequiredArgsConstructor
public class MemberLikeRouteController {

    private final MemberLikeRouteService likeService;

    // 좋아요 추가
    @PostMapping("/routes/{routeId}/likes")
    public ResponseEntity<?> like(
            @PathVariable Integer userId,
            @PathVariable Long routeId,
            @AuthenticationPrincipal TravelUser loginUser
    ) {
        checkSelf(userId, loginUser);
        likeService.like(userId, routeId);
        return ResponseEntity.ok().build();
    }

    // 좋아요 취소
    @DeleteMapping("/routes/{routeId}/likes")
    public ResponseEntity<?> unlike(
            @PathVariable Integer userId,
            @PathVariable Long routeId,
            @AuthenticationPrincipal TravelUser loginUser
    ) {
        checkSelf(userId, loginUser);
        likeService.unlike(userId, routeId);
        return ResponseEntity.ok().build();
    }

    // 좋아요 목록 조회
    @GetMapping("/likes")
    public ResponseEntity<?> getLikedRoutes(@PathVariable Integer userId,
                                            @AuthenticationPrincipal TravelUser loginUser) {
        checkSelf(userId, loginUser);
        // 엔티티 대신 DTO로 응답합니다 (비밀번호 해시·순환참조 노출 방지).
        return ResponseEntity.ok(likeService.getLikedRoutesDto(userId));
    }

    /** 비공개 일정은 상세 조회와 같이 본문 없이 비로그인 401, 다른 회원 403 으로 응답합니다. */
    @ExceptionHandler(RouteAccessDeniedException.class)
    ResponseEntity<Void> handleRouteAccessDenied(RouteAccessDeniedException e) {
        return ResponseEntity.status(e.getStatus()).build();
    }

    /** 경로의 userId가 로그인한 본인일 때만 허용합니다. */
    private void checkSelf(Integer userId, TravelUser loginUser) {
        if (loginUser == null || !Objects.equals(loginUser.getId(), userId)) {
            throw new AccessDeniedException("본인의 좋아요만 관리할 수 있습니다.");
        }
    }
}
