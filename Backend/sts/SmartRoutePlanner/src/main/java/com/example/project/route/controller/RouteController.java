package com.example.project.route.controller;

import com.example.project.route.dto.RouteCreateRequestDto;
import com.example.project.route.dto.RouteDetailResponseDto;
import com.example.project.route.dto.RouteListItemDto;
import com.example.project.route.service.RouteCommandService;
import com.example.project.route.service.RouteService;

import com.example.project.member.domain.TravelUser;

import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * RouteController
 * ---------------------------------------
 * 일정(Route) 관련 REST API 제공
 *
 * 기능:
 *  - 일정 생성 POST /api/route
 *  - 상세 조회 GET /api/route/{routeId}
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

    /** 일정 생성 */
    @PostMapping
    public Long createRoute(@RequestBody RouteCreateRequestDto dto,
                            @AuthenticationPrincipal TravelUser loginUser) {
        // 작성자는 요청 body의 memberId가 아니라 로그인한 사용자로 정합니다.
        return routeCommandService.createRoute(dto, loginUser.getId());
    }

    /** 일정 상세 조회 */
    @GetMapping("/{routeId}")
    public RouteDetailResponseDto getRouteDetail(
            @PathVariable("routeId") Long routeId
    ) {
        return routeService.getRouteDetail(routeId);
    }

    /**
     * 특정 회원의 일정 목록 조회 — 본인만 볼 수 있습니다.
     * 비로그인은 401, 다른 회원 ID 는 403 으로 응답합니다.
     * (GET /api/route/** 가 SecurityConfiguration 에서 permitAll 이라 여기서 직접 검사합니다.)
     */
    @GetMapping("/member/{memberId}")
    public ResponseEntity<List<RouteListItemDto>> getRoutesByMember(
            @PathVariable("memberId") Long memberId,
            @AuthenticationPrincipal TravelUser loginUser
    ) {
        if (loginUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        if (loginUser.getId() == null || memberId == null
                || loginUser.getId().longValue() != memberId.longValue()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        return ResponseEntity.ok(routeService.getRoutesByMember(memberId));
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
