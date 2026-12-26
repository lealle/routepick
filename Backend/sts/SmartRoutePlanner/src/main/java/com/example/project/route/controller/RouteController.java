package com.example.project.route.controller;

import com.example.project.route.dto.RouteCreateRequestDto;
import com.example.project.route.dto.RouteDetailResponseDto;
import com.example.project.route.dto.RouteListItemDto;
import com.example.project.route.dto.RouteVisibilityRequest;
import com.example.project.route.dto.RouteVisibilityResponse;
import com.example.project.route.exception.RouteAccessDeniedException;
import com.example.project.route.service.RouteCommandService;
import com.example.project.route.service.RouteService;

import com.example.project.member.domain.TravelUser;

import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;

/**
 * RouteController
 * ---------------------------------------
 * 일정(Route) 관련 REST API 제공
 *
 * 기능:
 *  - 일정 생성 POST /api/route
 *  - 상세 조회 GET /api/route/{routeId} (공개 일정은 누구나, 비공개 일정은 작성자만)
 *  - 공개 여부 변경 PATCH /api/route/{routeId}/visibility (작성자만)
 *  - 특정 회원의 일정 목록 조회 GET /api/route/member/{memberId}
 *  - 일정 수정 PUT /api/route/{routeId}
 *  - 일정 삭제 DELETE /api/route/{routeId}
 */
@RestController
@RequiredArgsConstructor
@RequestMapping("/api/route")
public class RouteController {

    private final RouteService routeService;
    private final RouteCommandService routeCommandService;

    /**
     * 일정 생성.
     * 응답을 받지 못해 다시 보낼 때 같은 Idempotency-Key(UUID)를 쓰면 처음 만든 일정의 ID를 돌려줍니다.
     * 같은 키로 다른 내용을 보내면 409(SAVE_KEY_REUSED)이고, 키가 없으면 매번 새 일정을 만듭니다.
     */
    @PostMapping
    public Long createRoute(@RequestBody RouteCreateRequestDto dto,
                            @RequestHeader(name = "Idempotency-Key", required = false) String idempotencyKey,
                            @AuthenticationPrincipal TravelUser loginUser) {
        // 작성자는 요청 body의 memberId가 아니라 로그인한 사용자로 정합니다.
        return routeCommandService.createRoute(dto, loginUser.getId(), idempotencyKey);
    }

    /**
     * 일정 상세 조회.
     * 공개 일정은 비로그인도 200, 비공개 일정은 비로그인 401 · 다른 회원 403 · 작성자 200.
     * (GET /api/route/** 가 SecurityConfiguration 에서 permitAll 이라 여기서 직접 검사합니다.
     *  GlobalExceptionHandler 가 RuntimeException 을 400 으로 바꾸므로 상태 코드는 직접 돌려줍니다.)
     */
    @GetMapping("/{routeId}")
    public ResponseEntity<RouteDetailResponseDto> getRouteDetail(
            @PathVariable("routeId") Long routeId,
            @AuthenticationPrincipal TravelUser loginUser
    ) {
        Integer viewerId = loginUser != null ? loginUser.getId() : null;
        try {
            return ResponseEntity.ok(routeService.getRouteDetail(routeId, viewerId));
        } catch (RouteAccessDeniedException e) {
            return ResponseEntity.status(e.getStatus()).build();
        }
    }

    /**
     * 공개 여부 변경 — 작성자만. 프론트 '공유하기'가 {"isPublic": true} 로 부릅니다.
     * 비로그인 401, 다른 회원 403, 값 없음 400, 작성자 200.
     * (비로그인 요청은 보통 보안 필터(anyRequest().authenticated())가 먼저 막습니다. 401 은 방어용입니다.)
     */
    @PatchMapping("/{routeId}/visibility")
    public ResponseEntity<RouteVisibilityResponse> changeVisibility(
            @PathVariable("routeId") Long routeId,
            @RequestBody(required = false) RouteVisibilityRequest body,
            @AuthenticationPrincipal TravelUser loginUser
    ) {
        if (loginUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        if (body == null || body.getIsPublic() == null) {
            return ResponseEntity.badRequest().build();
        }
        try {
            boolean isPublic = routeService.changeVisibility(routeId, loginUser.getId(), body.getIsPublic());
            return ResponseEntity.ok(new RouteVisibilityResponse(isPublic));
        } catch (RouteAccessDeniedException e) {
            return ResponseEntity.status(e.getStatus()).build();
        }
    }

    /**
     * 특정 회원의 일정 목록 조회 — 본인만 볼 수 있습니다.
     * 비로그인은 401, 다른 회원 ID 는 403 으로 응답합니다.
     * homeDate(YYYY-MM-DD, 화면이 보는 오늘)를 보내면 그날이나 전날에 끝난 일정에 lastDayEndMinute을 더합니다. 없으면 예전 목록 그대로입니다.
     * (GET /api/route/** 가 SecurityConfiguration 에서 permitAll 이라 여기서 직접 검사합니다.)
     */
    @GetMapping("/member/{memberId}")
    public ResponseEntity<List<RouteListItemDto>> getRoutesByMember(
            @PathVariable("memberId") Long memberId,
            @RequestParam(name = "homeDate", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate homeDate,
            @AuthenticationPrincipal TravelUser loginUser
    ) {
        if (loginUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        if (loginUser.getId() == null || memberId == null
                || loginUser.getId().longValue() != memberId.longValue()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        return ResponseEntity.ok(homeDate == null
                ? routeService.getRoutesByMember(memberId) : routeService.getRoutesByMember(memberId, homeDate));
    }

    /** 일정 수정 */
    @PutMapping("/{routeId}")
    public void updateRoute(
            @PathVariable("routeId") Long routeId,
            @RequestBody RouteCreateRequestDto dto,
            @AuthenticationPrincipal TravelUser loginUser
    ) {
        routeCommandService.updateRoute(routeId, dto, loginUser.getId());
    }

    /** 일정 삭제 */
    @DeleteMapping("/{routeId}")
    public void deleteRoute(
            @PathVariable("routeId") Long routeId,
            @AuthenticationPrincipal TravelUser loginUser
    ) {
        routeService.deleteRoute(routeId, loginUser.getId());
    }
}
