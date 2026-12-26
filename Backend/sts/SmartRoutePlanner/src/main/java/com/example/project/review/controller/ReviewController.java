package com.example.project.review.controller;

import com.example.project.member.domain.TravelUser;
import com.example.project.review.dto.ReviewCreateRequestDto;
import com.example.project.review.dto.ReviewResponseDto;
import com.example.project.review.service.ReviewService;
import com.example.project.route.exception.RouteAccessDeniedException;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;

/**
 * /api/review 하위의 리뷰(여행톡) 기능을 제공하는 컨트롤러.
 *
 * 기능:
 *  - 리뷰 작성
 *  - 일정별/일차별 리뷰 목록 조회
 *  - 리뷰 수정
 *  - 리뷰 삭제
 *
 * 회원 정보는 Security(로그인)에서 관리하며
 * 컨트롤러에서는 Principal을 통해 현재 로그인한 유저를 사용한다.
 */
@RestController
@RequiredArgsConstructor
@RequestMapping("/api/review")
public class ReviewController {

    private final ReviewService reviewService;

    /**
     * 리뷰 작성
     * POST /api/review
     *
     * 요청 본문에 routeId, dayIndex, content를 담고,
     * 로그인 정보는 Principal에서 가져온다.
     */
    @PostMapping
    public Long createReview(@Valid @RequestBody ReviewCreateRequestDto dto,
                             Principal principal) {
        return reviewService.createReview(dto, principal);
    }

    /**
     * 특정 일정 + 특정 일차 리뷰 조회. 비공개 일정의 리뷰는 일정 작성자만 볼 수 있다.
     */
    @GetMapping("/{routeId}/{dayIndex}")
    public List<ReviewResponseDto> getReviews(
            @PathVariable Long routeId,
            @PathVariable int dayIndex,
            @AuthenticationPrincipal TravelUser loginUser) {
        Integer viewerId = loginUser != null ? loginUser.getId() : null;
        return reviewService.getReviews(routeId, dayIndex, viewerId);
    }

    /**
     * 리뷰 수정
     * PUT /api/review/{reviewId}
     *
     * 본인 댓글만 수정 가능하며, Principal을 이용해 작성자 검증을 수행한다.
     */
    @PutMapping("/{reviewId}")
    public void updateReview(@PathVariable Long reviewId,
                             @Valid @RequestBody ReviewCreateRequestDto dto,
                             Principal principal) {
        reviewService.updateReview(reviewId, dto, principal);
    }

    /**
     * 리뷰 삭제
     * DELETE /api/review/{reviewId}
     *
     * 본인 댓글만 삭제 가능하다.
     */
    @DeleteMapping("/{reviewId}")
    public void deleteReview(@PathVariable Long reviewId,
                             Principal principal) {
        reviewService.deleteReview(reviewId, principal);
    }

    /** 비공개 일정은 상세 조회와 같이 본문 없이 비로그인 401, 다른 회원 403 으로 응답합니다. */
    @ExceptionHandler(RouteAccessDeniedException.class)
    ResponseEntity<Void> handleRouteAccessDenied(RouteAccessDeniedException e) {
        return ResponseEntity.status(e.getStatus()).build();
    }
}
