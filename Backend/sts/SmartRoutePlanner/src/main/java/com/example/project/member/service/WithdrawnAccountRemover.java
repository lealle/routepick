package com.example.project.member.service;

import java.time.LocalDate;

import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import com.example.project.ai.repository.AiGenerationJobRepository;
import com.example.project.member.repository.MemberLikeRouteRepository;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.member.domain.TravelUser;
import com.example.project.review.repository.ReviewRepository;
import com.example.project.route.repository.RouteDayRepository;
import com.example.project.route.repository.RoutePlaceRepository;
import com.example.project.route.repository.RouteRepository;
import com.example.project.security.token.TokenRepository;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

/** 복구 기한이 지난 탈퇴 회원의 계정, 일정, 리뷰, 좋아요, 로그인 기록, AI 작업을 모두 지웁니다. 되돌릴 수 없습니다. */
@Slf4j
@Service
@RequiredArgsConstructor
public class WithdrawnAccountRemover {

    private final TravelUserRepository users;
    private final RouteRepository routes;
    private final RoutePlaceRepository routePlaces;
    private final RouteDayRepository routeDays;
    private final ReviewRepository reviews;
    private final MemberLikeRouteRepository likes;
    private final TokenRepository tokens;
    private final AiGenerationJobRepository jobs;
    private final TransactionTemplate transaction;

    /** 회원마다 따로 저장합니다. 한 회원을 지우지 못해도 나머지는 지우고, 실패한 회원은 다음에 다시 시도합니다. */
    public void removeExpired() {
        LocalDate firstKeptDay = TravelUser.today().minusDays(TravelUser.RESTORE_DAYS);
        int removed = 0;
        for (Integer id : users.findIdsWithdrawnBefore(firstKeptDay)) {
            try {
                if (Boolean.TRUE.equals(transaction.execute(status -> remove(id)))) {
                    removed++;
                }
            } catch (RuntimeException e) {
                log.error("탈퇴 회원을 지우지 못했습니다. id={} 원인={}", id, e.getClass().getName());
            }
        }
        if (removed > 0) {
            log.info("복구 기한이 지난 탈퇴 회원 {}명을 지웠습니다.", removed);
        }
    }

    private boolean remove(Integer id) {
        // 목록을 읽은 뒤 복구했을 수 있으므로 잠근 뒤 다시 확인합니다.
        if (users.findByIdForUpdate(id).filter(user -> !user.isEnabled() && !user.canRestore()).isEmpty()) {
            return false;
        }
        likes.deleteAllByMember(id);
        reviews.deleteAllByMember(id);
        routePlaces.deleteAllByMember(id);
        routeDays.deleteAllByMember(id);
        routes.deleteAllByMember(id);
        tokens.deleteAllByMember(id);
        jobs.deleteAllByMember(id);
        users.deleteById(id);
        return true;
    }
}
