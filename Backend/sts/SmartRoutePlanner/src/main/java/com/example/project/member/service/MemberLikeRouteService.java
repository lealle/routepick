package com.example.project.member.service;

import java.util.List;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.project.global.exception.AlreadyLikedException;
import com.example.project.global.exception.LikeNotFoundException;
import com.example.project.global.exception.RouteNotFoundException;
import com.example.project.global.exception.UserNotFoundException;
import com.example.project.member.domain.MemberLikeRoute;
import com.example.project.member.domain.TravelUser;
import com.example.project.member.dto.LikeRouteResponse;
import com.example.project.member.repository.MemberLikeRouteRepository;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.route.domain.Route;
import com.example.project.route.repository.RouteRepository;
import com.example.project.route.service.RouteReadPolicy;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
@Transactional // delete 쿼리 메서드는 트랜잭션 안에서만 동작합니다.
public class MemberLikeRouteService {

    private final MemberLikeRouteRepository likeRepo;
    private final TravelUserRepository userRepo;
    private final RouteRepository routeRepo;

    // ============================================================
    // 좋아요 추가
    // ============================================================
    public MemberLikeRoute like(Integer userId, Long routeId) {

        TravelUser user = userRepo.findById(userId)
                .orElseThrow(UserNotFoundException::new);

        Route route = routeRepo.findById(routeId)
                .orElseThrow(RouteNotFoundException::new);
        RouteReadPolicy.checkReadable(route, userId);

        // 중복 체크
        if (likeRepo.existsByUserIdAndRouteId(userId, routeId)) {
            throw new AlreadyLikedException();
        }

        MemberLikeRoute like = MemberLikeRoute.builder()
                .user(user)
                .route(route)
                .build();

        return likeRepo.save(like);
    }

    // ============================================================
    // 좋아요 취소
    // ============================================================
    public void unlike(Integer userId, Long routeId) {

        if (!likeRepo.existsByUserIdAndRouteId(userId, routeId)) {
            throw new LikeNotFoundException();
        }

        likeRepo.deleteByUserIdAndRouteId(userId, routeId);
    }

    // ============================================================
    // 좋아요 목록 (엔티티 그대로). 다른 회원의 비공개 일정은 뺍니다. 좋아요 자체는 지우지 않습니다.
    // ============================================================
    public List<MemberLikeRoute> getLikedRoutes(Integer userId) {

        TravelUser user = userRepo.findById(userId)
                .orElseThrow(UserNotFoundException::new);

        return likeRepo.findByUser(user).stream()
                .filter(like -> RouteReadPolicy.canRead(like.getRoute(), userId))
                .toList();
    }

    // ============================================================
    // 좋아요 목록 (DTO 변환 버전)
    // ============================================================
    public List<LikeRouteResponse> getLikedRoutesDto(Integer userId) {

        return getLikedRoutes(userId).stream()
                .map(like -> LikeRouteResponse.builder()
                        .likeId(like.getId())
                        .routeId(like.getRoute().getId())
                        .routeName(like.getRoute().getTitle())   // Route 엔티티의 제목
                        .likeDate(like.getLikeDate())
                        .build()
                ).toList();
    }
}
