package com.example.project.route;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.example.project.global.GlobalExceptionHandler;
import com.example.project.member.controller.MemberLikeRouteController;
import com.example.project.member.controller.TravelUserController;
import com.example.project.member.domain.MemberLikeRoute;
import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.MemberLikeRouteRepository;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.member.service.MemberLikeRouteService;
import com.example.project.member.service.TravelUserService;
import com.example.project.review.controller.ReviewController;
import com.example.project.review.domain.Review;
import com.example.project.review.repository.ReviewRepository;
import com.example.project.review.service.ReviewService;
import com.example.project.route.controller.RouteController;
import com.example.project.route.domain.Route;
import com.example.project.route.repository.RoutePlaceRepository;
import com.example.project.route.repository.RouteRepository;
import com.example.project.route.service.RouteCommandService;
import com.example.project.route.service.RouteService;
import com.example.project.security.token.TokenRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 비공개 일정의 리뷰와 좋아요도 상세 조회와 같은 권한으로 막는지 확인합니다.
 * 컨트롤러와 서비스는 실제 코드이고 저장소는 메모리 목록을 쓰는 가짜입니다. DB, 스프링 컨텍스트, 포트를 쓰지 않습니다.
 * 보안 필터가 없으므로 비로그인 사례는 필터를 지나온 경우의 방어만 확인합니다.
 */
class PrivateRouteAccessTest {

    static final long ROUTE_ID = 10L;
    static final String TITLE = "secret-title";
    static final String CONTENT = "secret-review";

    final TravelUser owner = user(1000, "owner");
    final TravelUser other = user(2000, "other");
    final Route route = route(ROUTE_ID, TITLE);
    final List<Review> reviews = new ArrayList<>();
    final List<MemberLikeRoute> likes = new ArrayList<>();

    final RouteRepository routeRepository = mock(RouteRepository.class);
    final RoutePlaceRepository routePlaceRepository = mock(RoutePlaceRepository.class);
    final TravelUserRepository userRepository = mock(TravelUserRepository.class);
    final ReviewRepository reviewRepository = mock(ReviewRepository.class);
    final MemberLikeRouteRepository likeRepository = mock(MemberLikeRouteRepository.class);
    final RouteCommandService routeCommandService = mock(RouteCommandService.class);

    MockMvc mvc;

    @BeforeEach
    void setUp() {
        when(routeRepository.findById(ROUTE_ID)).thenReturn(Optional.of(route));
        for (TravelUser user : List.of(owner, other)) {
            when(userRepository.findById(user.getId())).thenReturn(Optional.of(user));
            when(userRepository.findByIdForUpdate(user.getId())).thenReturn(Optional.of(user));
            when(userRepository.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
            when(likeRepository.findByUser(user)).thenAnswer(call ->
                    likes.stream().filter(like -> like.getUser() == user).toList());
        }
        when(likeRepository.existsByUserIdAndRouteId(anyInt(), anyLong())).thenAnswer(call -> likes.stream()
                .anyMatch(like -> like.getUser().getId().equals(call.getArgument(0))
                        && like.getRoute().getId().equals(call.getArgument(1))));
        when(likeRepository.save(any())).thenAnswer(call -> {
            likes.add(call.getArgument(0));
            return call.getArgument(0);
        });
        when(reviewRepository.findByRoute_IdAndDayIndexOrderByCreatedAtAsc(ROUTE_ID, 1))
                .thenAnswer(call -> List.copyOf(reviews));
        when(reviewRepository.save(any())).thenAnswer(call -> {
            Review review = call.getArgument(0);
            review.setId(reviews.size() + 1L);
            reviews.add(review);
            return review;
        });

        RouteService routeService = new RouteService(routeRepository, routePlaceRepository, userRepository,
                reviewRepository, likeRepository);
        mvc = MockMvcBuilders.standaloneSetup(
                        new RouteController(routeService, routeCommandService),
                        new ReviewController(new ReviewService(reviewRepository, routeRepository, userRepository)),
                        new MemberLikeRouteController(
                                new MemberLikeRouteService(likeRepository, userRepository, routeRepository)),
                        new TravelUserController(
                                new TravelUserService(mock(PasswordEncoder.class), userRepository, likeRepository,
                                        mock(TokenRepository.class), routeService)))
                .setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @AfterEach
    void logout() {
        SecurityContextHolder.clearContext();
    }

    // ---------------------------------------------------------------- 리뷰 조회

    @Test
    void 비공개_일정의_리뷰는_타인에게_403이고_리뷰를_조회하지_않는다() throws Exception {
        addReview(owner);

        assertDenied(send(readReviews(), other), 403);

        verifyNoInteractions(reviewRepository);
    }

    @Test
    void 비공개_일정의_리뷰는_비로그인에게_401이고_리뷰를_조회하지_않는다() throws Exception {
        addReview(owner);

        assertDenied(send(readReviews(), null), 401);

        verifyNoInteractions(reviewRepository);
    }

    @Test
    void 비공개_일정의_리뷰를_작성자는_본다() throws Exception {
        addReview(other);

        JsonNode body = ok(send(readReviews(), owner));

        assertThat(body).hasSize(1);
        assertThat(body.at("/0/content").asText()).isEqualTo(CONTENT);
    }

    @Test
    void 공개_일정의_리뷰는_타인도_본다() throws Exception {
        route.setPublic(true);
        addReview(owner);

        assertThat(ok(send(readReviews(), other))).hasSize(1);
    }

    @Test
    void 없는_일정의_리뷰_조회는_기존대로_빈_목록이다() throws Exception {
        assertThat(ok(send(get("/api/review/999/1"), other))).isEmpty();
    }

    // ---------------------------------------------------------------- 리뷰 등록

    @Test
    void 비공개_일정에_타인은_리뷰를_쓸_수_없다() throws Exception {
        assertDenied(send(writeReview(), other), 403);

        verify(reviewRepository, never()).save(any());
    }

    @Test
    void 로그인하지_않으면_리뷰를_쓸_수_없다() throws Exception {
        assertThat(send(writeReview(), null).getStatus()).isBetween(400, 499);

        verifyNoInteractions(reviewRepository);
    }

    @Test
    void 비공개_일정에_작성자는_리뷰를_쓴다() throws Exception {
        ok(send(writeReview(), owner));

        assertThat(reviews).singleElement().satisfies(review -> {
            assertThat(review.getUser()).isSameAs(owner);
            assertThat(review.getRoute()).isSameAs(route);
            assertThat(review.getContent()).isEqualTo(CONTENT);
        });
    }

    @Test
    void 공개_일정에는_타인도_리뷰를_쓴다() throws Exception {
        route.setPublic(true);

        ok(send(writeReview(), other));

        assertThat(reviews).hasSize(1);
    }

    // ---------------------------------------------------------------- 좋아요 추가

    @Test
    void 비공개_일정에_타인은_좋아요를_누를_수_없다() throws Exception {
        assertDenied(send(like(other), other), 403);

        verify(likeRepository, never()).save(any());
    }

    @Test
    void 로그인하지_않으면_좋아요를_누를_수_없다() throws Exception {
        assertThat(send(like(other), null).getStatus()).isBetween(400, 499);

        verifyNoInteractions(likeRepository, routeRepository);
    }

    @Test
    void 비공개_일정에_작성자는_좋아요를_누른다() throws Exception {
        assertThat(send(like(owner), owner).getStatus()).isEqualTo(200);

        assertThat(likes).hasSize(1);
    }

    @Test
    void 공개_일정에는_타인도_좋아요를_누른다() throws Exception {
        route.setPublic(true);

        assertThat(send(like(other), other).getStatus()).isEqualTo(200);

        assertThat(likes).hasSize(1);
    }

    // ---------------------------------------------------------------- 좋아요 목록 (주소가 두 개)

    @Test
    void 좋아요_목록에서_타인의_비공개_일정만_빠진다() throws Exception {
        Route shown = route(11L, "public-title");
        shown.setPublic(true);
        addLike(other, route);
        addLike(other, shown);

        for (MockHttpServletRequestBuilder list : likeLists(other)) {
            MockHttpServletResponse response = send(list, other);

            assertThat(ok(response)).hasSize(1);
            assertThat(text(response)).contains("public-title").doesNotContain(TITLE);
        }
        assertThat(likes).hasSize(2);
    }

    @Test
    void 좋아요_목록에서_작성자는_자기_비공개_일정을_본다() throws Exception {
        addLike(owner, route);

        for (MockHttpServletRequestBuilder list : likeLists(owner)) {
            MockHttpServletResponse response = send(list, owner);

            assertThat(ok(response)).hasSize(1);
            assertThat(text(response)).contains(TITLE);
        }
    }

    @Test
    void 로그인하지_않으면_좋아요_목록을_조회하지_않는다() throws Exception {
        addLike(other, route);

        for (MockHttpServletRequestBuilder list : likeLists(other)) {
            MockHttpServletResponse response = send(list, null);

            assertThat(response.getStatus()).isBetween(400, 499);
            assertThat(text(response)).doesNotContain(TITLE);
        }
        verifyNoInteractions(likeRepository);
    }

    // ---------------------------------------------------------------- 공개했다가 다시 비공개

    @Test
    void 다시_비공개로_바꾸면_타인에게_숨기고_저장된_리뷰와_좋아요는_지우지_않는다() throws Exception {
        route.setPublic(true);
        ok(send(writeReview(), other));
        assertThat(send(like(other), other).getStatus()).isEqualTo(200);

        route.setPublic(false);

        assertDenied(send(get("/api/route/" + ROUTE_ID), other), 403);
        assertDenied(send(readReviews(), other), 403);
        assertDenied(send(writeReview(), other), 403);
        assertDenied(send(like(other), other), 403); // 이미 누른 좋아요가 있어도 중복 안내보다 권한이 먼저다
        for (MockHttpServletRequestBuilder list : likeLists(other)) {
            assertThat(ok(send(list, other))).isEmpty();
        }
        assertThat(ok(send(readReviews(), owner))).hasSize(1);
        assertThat(reviews).hasSize(1);
        assertThat(likes).hasSize(1);
        verify(reviewRepository, never()).delete(any());
        verify(likeRepository, never()).deleteByUserIdAndRouteId(anyInt(), anyLong());

        route.setPublic(true);

        assertThat(ok(send(readReviews(), other))).hasSize(1);
        for (MockHttpServletRequestBuilder list : likeLists(other)) {
            assertThat(ok(send(list, other))).hasSize(1);
        }
    }

    @Test
    void 다시_비공개가_된_일정의_좋아요도_본인이_취소할_수_있다() throws Exception {
        addLike(other, route);

        assertThat(send(delete("/api/v1/users/2000/routes/10/likes"), other).getStatus()).isEqualTo(200);

        verify(likeRepository).deleteByUserIdAndRouteId(2000, ROUTE_ID);
    }

    // ---------------------------------------------------------------- helpers

    private static MockHttpServletRequestBuilder readReviews() {
        return get("/api/review/" + ROUTE_ID + "/1");
    }

    private static MockHttpServletRequestBuilder writeReview() {
        return post("/api/review").contentType(MediaType.APPLICATION_JSON)
                .content("{\"routeId\":" + ROUTE_ID + ",\"dayIndex\":1,\"content\":\"" + CONTENT + "\"}");
    }

    private static MockHttpServletRequestBuilder like(TravelUser user) {
        return post("/api/v1/users/" + user.getId() + "/routes/" + ROUTE_ID + "/likes");
    }

    private static List<MockHttpServletRequestBuilder> likeLists(TravelUser user) {
        return List.of(get("/api/v1/users/" + user.getId() + "/likes"), get("/api/user/likes"));
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, TravelUser user) throws Exception {
        SecurityContextHolder.clearContext();
        if (user != null) {
            var login = new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities());
            SecurityContextHolder.getContext().setAuthentication(login);
            request.principal(login);
        }
        return mvc.perform(request).andReturn().getResponse();
    }

    /** 상세 조회의 거절과 같이 본문이 비어 있어야 합니다. */
    private static void assertDenied(MockHttpServletResponse response, int status) throws Exception {
        assertThat(response.getStatus()).isEqualTo(status);
        assertThat(text(response)).isEmpty();
    }

    private static JsonNode ok(MockHttpServletResponse response) throws Exception {
        assertThat(response.getStatus()).isEqualTo(200);
        return new ObjectMapper().readTree(text(response));
    }

    private static String text(MockHttpServletResponse response) throws Exception {
        return response.getContentAsString(StandardCharsets.UTF_8);
    }

    private void addReview(TravelUser writer) {
        Review review = new Review();
        review.setId(1L);
        review.setRoute(route);
        review.setUser(writer);
        review.setDayIndex(1);
        review.setContent(CONTENT);
        reviews.add(review);
    }

    private void addLike(TravelUser user, Route liked) {
        likes.add(MemberLikeRoute.builder().id(likes.size() + 1L).user(user).route(liked).build());
    }

    private Route route(long id, String title) {
        Route created = new Route();
        created.setId(id);
        created.setUser(owner);
        created.setTitle(title);
        return created;
    }

    private static TravelUser user(int id, String name) {
        return TravelUser.builder().id(id).nickname(name).email(name + "@example.invalid").build();
    }
}
